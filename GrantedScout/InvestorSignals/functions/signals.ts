import { defineFunction, defineSchema, logger } from "@uipath/coded-functions-js-sdk";
import { readOptionalAsset } from "./_helpers.ts";

interface Input {
  /** Feed posts older than this many days are left out */
  max_age_days?: number;
}

interface Signal {
  /** "YC" or "a16z" */
  firm: string;
  /** Where it came from, e.g. "YC Requests for Startups · Winter 2027" */
  collection: string;
  title: string;
  author: string;
  summary: string;
  url: string;
  /** ISO date for feed posts; empty for pages that carry no date */
  date: string;
  /** In the firm's newest list (the latest RFS season, the latest Big Ideas year) or posted in the last 30 days */
  latest: boolean;
}

interface Output {
  signals: Signal[];
  /** The same signals as compact text for the scouts' prompts */
  digest: string;
  count: number;
  /** Sources that could not be read; the night carries on without them */
  warning: string;
}

/* What the firms say they want built. A source is one of:
     yc_rfs       YC's Requests for Startups page: the newest season, plus the one before
     a16z_ideas   a16z's yearly Big Ideas series: the newest year that is published
     feed         an RSS feed: recent posts, title and teaser
   The list can be replaced with a JSON asset Granted_Signal_Sources in the job's folder. */
type Source = { kind: "yc_rfs" | "a16z_ideas" | "feed"; firm: string; url: string; name?: string };
const DEFAULT_SOURCES: Source[] = [
  { kind: "yc_rfs", firm: "YC", url: "https://www.ycombinator.com/rfs" },
  { kind: "a16z_ideas", firm: "a16z", url: "https://a16z.com/newsletter/big-ideas-{year}-part-{part}/" },
];
// a16z's Substack feeds (a16z.substack.com, speedrun.substack.com) answer 403 to UiPath's cloud, so they are not defaults;
// a feed that does answer can be added through the asset.
const SOURCES_ASSET = "Granted_Signal_Sources";
const DIGEST_MAX_CHARS = 28_000;
const UA = "Mozilla/5.0 (compatible; GrantedScout/1.0)";

export default defineFunction({
  name: "read-investor-signals",
  description: "Read what YC and a16z say they want built (YC's Requests for Startups, a16z's Big Ideas and recent posts) as short items for tonight's scouts.",
  input: defineSchema<Input>(),
  output: defineSchema<Output>(),
  handler: async (input, ctx) => {
    const maxAge = Math.max(7, Math.min(365, input.max_age_days ?? 60));
    const problems: string[] = [];
    let sources = DEFAULT_SOURCES;
    try {
      const token = ctx.robot?.accessToken || process.env["UIPATH_ACCESS_TOKEN"] || "";
      const raw = ctx.platform && token ? await readOptionalAsset(ctx.platform, token, ctx.robot?.key ?? "", ctx.platform.folderKey, SOURCES_ASSET) : null;
      if (raw) sources = JSON.parse(raw) as Source[];
    } catch (e) {
      problems.push(`${SOURCES_ASSET} could not be read, so the built-in sources were used: ${msg(e)}`);
    }

    const signals: Signal[] = [];
    // Signals make the night better but are never worth failing it over: each source stands alone.
    await Promise.all(
      sources.map(async (s) => {
        try {
          const got = s.kind === "yc_rfs" ? await readYc(s) : s.kind === "a16z_ideas" ? await readBigIdeas(s) : await readFeed(s, maxAge);
          if (!got.length) throw new Error("no items found (the page layout may have changed)");
          signals.push(...got);
        } catch (e) {
          problems.push(`${s.name ?? s.url}: ${msg(e)}`);
        }
      }),
    );
    const order = (x: Signal) => (x.firm === "YC" ? 0 : 1) * 10 + (x.latest ? 0 : 1);
    signals.sort((a, b) => order(a) - order(b) || b.date.localeCompare(a.date));
    const warning = problems.length ? `Some investor signals could not be read: ${problems.join("; ")}` : "";
    if (warning) logger.warn(warning);
    logger.info(`Read ${signals.length} investor signals from ${sources.length - problems.length}/${sources.length} sources`);
    return { signals, digest: digest(signals), count: signals.length, warning };
  },
});

/* YC's RFS page is grouped by season: an h2 per season, then an entry per
   request (a div with an id, an h3 title, "By <author>", the text in a
   pre-wrapped div). Only the season shown first is in the HTML. */
async function readYc(s: Source): Promise<Signal[]> {
  const html = await get(s.url);
  const seasons = [...html.matchAll(/<h2[^>]*>([^<]*(?:Winter|Spring|Summer|Fall) \d{4})<\/h2>/g)].map((m) => ({ name: text(m[1]), at: m.index! }));
  const out: Signal[] = [];
  seasons.slice(0, 2).forEach((season, i) => {
    const end = seasons[i + 1]?.at ?? html.length;
    const part = html.slice(season.at, end);
    for (const m of part.matchAll(/<div id="([a-z0-9-]+)">([\s\S]*?)(?=<div id="[a-z0-9-]+">|$)/g)) {
      const title = text(m[2].match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? "");
      if (!title) continue;
      const author = text(m[2].match(/By<!-- --> <a[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? "");
      const body = text(m[2].match(/class="whitespace-pre-wrap[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "");
      out.push({ firm: "YC", collection: `YC Requests for Startups · ${season.name}`, title, author, summary: clip(body, 450), url: `${s.url}#${m[1]}`, date: "", latest: i === 0 });
    }
  });
  return out;
}

/* a16z's Big Ideas come out each December in parts: an h2 per idea followed
   by the partner's name in bold (an h2 with no name is a section heading).
   The newest year that is published wins, so next year's list is picked up
   on its own. */
async function readBigIdeas(s: Source): Promise<Signal[]> {
  const year = new Date().getUTCFullYear();
  for (const y of [year + 1, year, year - 1]) {
    const out: Signal[] = [];
    for (let part = 1; part <= 4; part++) {
      const url = s.url.replace("{year}", String(y)).replace("{part}", String(part));
      const html = await get(url).catch(() => null);
      if (!html) break;
      const main = html.slice(Math.max(0, html.search(/<h1[^>]*>/)));
      const heads = [...main.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>\s*(?:<(?:strong|h4)[^>]*>([\s\S]*?)<\/(?:strong|h4)>)?/g)];
      let section = "";
      heads.forEach((h, i) => {
        const title = text(h[1]);
        if (!h[2]) { section = title; return; }
        const end = heads[i + 1]?.index ?? main.length;
        const body = [...main.slice(h.index! + h[0].length, end).matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((p) => text(p[1])).join(" ");
        out.push({ firm: "a16z", collection: `a16z Big Ideas ${y}${section ? ` · ${section}` : ""}`, title, author: text(h[2]), summary: clip(body, 200), url, date: "", latest: true });
      });
    }
    if (out.length) return out;
  }
  return [];
}

async function readFeed(s: Source, maxAge: number): Promise<Signal[]> {
  const xml = await get(s.url);
  const cutoff = Date.now() - maxAge * 86_400_000;
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map((m) => {
      const tag = (t: string) => text(m[1].match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`))?.[1] ?? "");
      const when = Date.parse(tag("pubDate"));
      return { firm: s.firm, collection: s.name ?? s.url, title: tag("title"), author: tag("dc:creator"), summary: clip(tag("description"), 160), url: tag("link"), date: isNaN(when) ? "" : new Date(when).toISOString().slice(0, 10), latest: !isNaN(when) && when > Date.now() - 30 * 86_400_000, when };
    })
    .filter((x) => x.title && (isNaN(x.when) || x.when >= cutoff))
    .slice(0, 10)
    .map(({ when: _when, ...x }) => x);
}

function digest(signals: Signal[]): string {
  let out = "";
  let group = "";
  for (const s of signals) {
    if (s.collection !== group) { group = s.collection; out += `\n## ${group}\n`; }
    const line = `- ${s.latest ? "[latest] " : ""}${s.title}${s.author ? ` (${s.author})` : ""}${s.date ? `, ${s.date}` : ""}: ${s.summary} <${s.url}>\n`;
    if (out.length + line.length > DIGEST_MAX_CHARS) break;
    out += line;
  }
  return out.trim();
}

async function get(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,application/rss+xml,*/*" }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.text();
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", mdash: "—", ndash: "–", hellip: "…" };
function text(html: string): string {
  return html
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
