import { defineFunction, defineSchema, FunctionError, logger } from "@uipath/coded-functions-js-sdk";
import { readAsset, readOptionalAsset } from "./_helpers.ts";
import { github, type Manifest, type ManifestEntry } from "./_github.ts";

// Ventures are scored on pain, market_pull, timing, gap, wedge; builds on wow, shareability, buildability, freshness, usefulness.
// Written out key by key: the schema builder can't read a type made from the key lists below.
interface Scores {
  pain?: number;
  market_pull?: number;
  timing?: number;
  gap?: number;
  wedge?: number;
  wow?: number;
  shareability?: number;
  buildability?: number;
  freshness?: number;
  usefulness?: number;
}
const VENTURE_KEYS = ["pain", "market_pull", "timing", "gap", "wedge"] as const;
const BUILD_KEYS = ["wow", "shareability", "buildability", "freshness", "usefulness"] as const;

/** The brief as IdeaRanker wrote it; filed in the library as data/ideas/<id>.json. */
interface Idea {
  /** venture or build */
  track?: string;
  short_name?: string;
  tool_name?: string;
  effort?: string;
  build_plan?: string;
  launch_post?: string;
  could_grow?: boolean;
  verdict?: string;
  score?: number;
  scores?: Scores;
  category?: string;
  tags?: string[];
  pain_type?: string;
  one_liner?: string;
  problem?: string;
  target_customer?: string;
  why_now?: string;
  comparables?: string;
  market_note?: string;
  risks?: string;
  riskiest_assumptions?: string;
  first_customers?: string;
  validation_test?: string;
  reasoning?: string;
  candidates_considered?: string;
  research_notes?: string;
  sources?: string[];
  inspiration_urls?: string[];
  post_url?: string;
  summary?: string;
}

interface Input {
  /** Complete HTML document to publish */
  html: string;
  /** Tool name as IdeaRanker wrote it, used for the idea's full name and the commit message */
  tool_name: string;
  /** The brief to file in the library alongside the prototype */
  idea?: Record<string, unknown>;
  /** The night's best idea from the other track */
  runner_up?: Record<string, unknown>;
  /** The runner-up's prototype; empty when it was not built or failed validation, and the runner-up is filed as a brief only */
  runner_html?: string;
  /** One sentence describing the runner-up's prototype */
  runner_summary?: string;
  /** "sample" for runs on the built-in sample posts; those are filed on the test branch */
  run_mode?: string;
  /** Date the idea is filed under (YYYY-MM-DD). Defaults to today's UTC date. */
  path_prefix?: string;
  /**
   * Orchestrator folder holding the GitHub_Granted_* assets; empty means the job's own folder
   * @default ""
   */
  assets_folder?: string;
  /** Flow settings the run passes along (e.g. errorHandlingEnabled); ignored here */
  [key: string]: unknown;
}

interface Output {
  url: string;
  path: string;
  commit_sha: string;
  /** Library id, e.g. 2026-10-27-ledger */
  id: string;
  /** "live" when the idea went into the public library, "test" when it went to the test branch */
  catalog: string;
  /** Library id of the runner-up, or "" when there was none or it was a repeat */
  runner_up_id: string;
  /** The runner-up's prototype URL, or "" when it was filed as a brief only */
  runner_up_url: string;
}

const LIVE_BRANCH = "main";
const TEST_BRANCH = "catalog-test";
// A deployment whose own folder holds this asset with the value "test" never writes to the live library.
const MODE_ASSET = "Granted_Catalog_Mode";

export default defineFunction({
  name: "publish-to-github-pages",
  description: "File a prototype and its brief in the Granted library on GitHub Pages, in one commit, and return the prototype's URL.",
  input: defineSchema<Input>(),
  output: defineSchema<Output>(),
  handler: async (input, ctx) => {
    if (!input.html.trim()) throw new FunctionError("html is empty", { errorCode: "EMPTY_HTML" });

    const token = ctx.robot?.accessToken || process.env["UIPATH_ACCESS_TOKEN"] || "";
    if (!token) throw new FunctionError("Robot token unavailable — local dev: set UIPATH_ACCESS_TOKEN", { errorCode: "NO_ROBOT_TOKEN" });
    if (!ctx.platform) throw new FunctionError("Platform context unavailable", { errorCode: "NO_PLATFORM" });

    const folder = input.assets_folder || "";
    const read = (name: string) => readAsset(ctx.platform!, token, ctx.robot?.key ?? "", folder, name);
    const [ghToken, owner, repo, modeAsset] = await Promise.all([
      read("GitHub_Granted_Token"),
      read("GitHub_Granted_Owner"),
      read("GitHub_Granted_Repo"),
      readOptionalAsset(ctx.platform, token, ctx.robot?.key ?? "", ctx.platform.folderKey, MODE_ASSET),
    ]);
    const test = input.run_mode === "sample" || modeAsset?.trim().toLowerCase() === "test";
    const branch = test ? TEST_BRANCH : LIVE_BRANCH;
    logger.info(`Catalog mode: ${test ? "test" : "live"} (run_mode=${input.run_mode ?? "unset"}, ${MODE_ASSET}=${modeAsset ?? "not set"})`);

    const gh = github(ghToken, owner, repo);
    if (test) await gh.ensureBranch(TEST_BRANCH, LIVE_BRANCH);

    const idea = (input.idea ?? {}) as Idea;
    const date = (input.path_prefix || new Date().toISOString().slice(0, 10)).replace(/^\/+|\/+$/g, "");
    const fullName = input.tool_name.trim();
    const shortName = (idea.short_name || fullName.split(/\s+\(|\s+—\s+|\s+-\s+/)[0] || fullName).trim();
    const baseId = `${date}-${slugify(shortName) || "idea"}`;

    const runnerIn = input.runner_up as Idea | undefined;
    const runner = runnerIn?.short_name?.trim() ? runnerIn : null;

    // A concurrent commit can move the branch between reading the manifest and updating it; start over when that happens.
    for (let attempt = 1; ; attempt++) {
      const head = await gh.headCommit(branch);
      const manifest = await gh.readManifest(branch);
      const taken = new Set(manifest.ideas.map((e) => e.id));
      const pastNames = new Set(manifest.ideas.map((e) => String(e.short_name ?? "").trim().toLowerCase()));
      // Re-runs never overwrite: a second idea with the same name on the same day gets its own folder.
      const freeId = (base: string) => { let id = base; for (let n = 2; taken.has(id); n++) id = `${base}-${n}`; taken.add(id); return id; };
      let number = manifest.ideas.reduce((m, e) => Math.max(m, Number(e.number) || 0), 0);

      const id = freeId(baseId);
      const prototypeDir = `ideas/${id}`;
      const url = test
        ? `https://github.com/${owner}/${repo}/blob/${branch}/${prototypeDir}/index.html`
        : `https://${owner.toLowerCase()}.github.io/${repo}/${prototypeDir}/`;
      const lead = fileIdea(idea, { id, number: ++number, date, fullName, shortName, url, existing: manifest.ideas });

      // The runner-up is only filed when it is new to the library.
      let second: ReturnType<typeof fileIdea> | null = null;
      if (runner) {
        const name = runner.short_name!.trim();
        if (pastNames.has(name.toLowerCase()) || name.toLowerCase() === shortName.toLowerCase()) {
          logger.warn(`Runner-up ${name} is already in the library; not filing it`);
        } else {
          const rid = freeId(`${date}-${slugify(name) || "idea"}`);
          const runnerUrl = input.runner_html?.trim()
            ? test ? `https://github.com/${owner}/${repo}/blob/${branch}/ideas/${rid}/index.html` : `https://${owner.toLowerCase()}.github.io/${repo}/ideas/${rid}/`
            : null;
          second = fileIdea({ ...runner, summary: input.runner_summary || runner.summary }, { id: rid, number: ++number, date, fullName: runner.tool_name?.trim() || name, shortName: name, url: runnerUrl, existing: manifest.ideas });
          lead.record.sibling = rid;
          lead.entry.sibling = rid;
          second.record.sibling = id;
          second.entry.sibling = id;
          // A brief-only entry still benefits from the night's research notes.
          second.record.research_notes ||= idea.research_notes ?? "";
          second.record.candidates_considered ||= idea.candidates_considered ?? "";
        }
      }

      const nextManifest: Manifest = { updated: new Date().toISOString(), ideas: [...manifest.ideas, lead.entry, ...(second ? [second.entry] : [])] };
      const files = [
        { path: `${prototypeDir}/index.html`, content: input.html },
        { path: `data/ideas/${id}.json`, content: JSON.stringify(lead.record, null, 2) + "\n" },
        ...(second ? [{ path: `data/ideas/${second.record.id}.json`, content: JSON.stringify(second.record, null, 2) + "\n" }] : []),
        ...(second?.record.prototype_url ? [{ path: `ideas/${second.record.id}/index.html`, content: input.runner_html! }] : []),
        { path: "data/ideas.json", content: JSON.stringify(nextManifest, null, 2) + "\n" },
      ];
      const message = `Granted: ${shortName}${second ? ` and ${second.record.short_name}` : ""} (${date})`;
      const commit = await gh.commit(head, files, message);
      if (await gh.moveBranch(branch, commit)) {
        logger.info(`Filed ${id} as No. ${lead.record.number}${second ? ` and ${second.record.id} as No. ${second.record.number}` : ""} on ${owner}/${repo}@${branch} → ${url}`);
        return { url, path: `${prototypeDir}/index.html`, commit_sha: commit, id, catalog: test ? "test" : "live", runner_up_id: second ? String(second.record.id) : "", runner_up_url: second?.record.prototype_url ? String(second.record.prototype_url) : "" };
      }
      if (attempt >= 3) throw new FunctionError(`Branch ${branch} kept moving; gave up after ${attempt} attempts`, { errorCode: "GITHUB_BRANCH_MOVED" });
      logger.warn(`Branch ${branch} moved during the commit; retrying (${attempt})`);
    }
  },
});

interface Filing {
  id: string;
  number: number;
  date: string;
  fullName: string;
  shortName: string;
  /** Prototype URL; null for a brief without a prototype */
  url: string | null;
  existing: ManifestEntry[];
}

function fileIdea(idea: Idea, f: Filing) {
  const track = idea.track === "build" ? "build" : "venture";
  const sources = list(idea.sources);
  const inspiration = list(idea.inspiration_urls).length ? list(idea.inspiration_urls) : list([idea.post_url]);
  // Reuse an existing topic's spelling so "agent reliability" and "Agent reliability" share a shelf.
  const category = matchCategory(idea.category, f.existing);
  const scores = scoresOrNull(idea.scores, track);
  const record: Record<string, unknown> = {
    id: f.id, number: f.number, date: f.date,
    track,
    short_name: f.shortName,
    name: f.fullName,
    verdict: idea.verdict ?? null,
    score: typeof idea.score === "number" ? idea.score : null,
    scores,
    effort: idea.effort || null,
    category,
    tags: list(idea.tags).map((t) => t.toLowerCase()),
    pain_type: idea.pain_type || null,
    one_liner: idea.one_liner ?? "",
    problem: idea.problem ?? "",
    target_customer: idea.target_customer ?? "",
    why_now: idea.why_now ?? "",
    comparables: idea.comparables ?? "",
    market_note: idea.market_note ?? "",
    risks: idea.risks ?? "",
    riskiest_assumptions: idea.riskiest_assumptions ?? "",
    first_customers: idea.first_customers ?? "",
    validation_test: idea.validation_test ?? "",
    build_plan: idea.build_plan ?? "",
    launch_post: idea.launch_post ?? "",
    could_grow: track === "build" ? idea.could_grow === true : null,
    reasoning: idea.reasoning ?? "",
    candidates_considered: idea.candidates_considered ?? "",
    research_notes: idea.research_notes ?? "",
    sources,
    inspiration,
    prototype_url: f.url,
    prototype_summary: idea.summary ?? "",
  };
  const entry: ManifestEntry = {
    id: f.id, number: f.number, date: f.date, track, short_name: f.shortName, verdict: record.verdict, score: record.score, scores,
    effort: record.effort, category, tags: record.tags, pain_type: record.pain_type, one_liner: record.one_liner,
    prototype_url: f.url, sources_count: sources.length, superseded_by: null,
  };
  return { record, entry };
}

const list = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim()) : []);

function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
}

function scoresOrNull(s: Scores | undefined, track: string): Scores | null {
  if (!s) return null;
  const keys = track === "build" ? BUILD_KEYS : VENTURE_KEYS;
  const out: Scores = {};
  for (const k of keys) if (typeof s[k] === "number") out[k] = s[k];
  return Object.keys(out).length === keys.length ? out : null;
}

function matchCategory(category: string | undefined, existing: ManifestEntry[]): string | null {
  const c = category?.trim();
  if (!c) return null;
  const same = existing.find((e) => typeof e.category === "string" && e.category.toLowerCase() === c.toLowerCase());
  return same?.category ?? c;
}
