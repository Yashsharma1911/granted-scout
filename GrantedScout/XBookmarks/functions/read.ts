import { defineFunction, defineSchema, FunctionError, logger } from "@uipath/coded-functions-js-sdk";
import { orchestrator, readAsset, readCredential, updateCredential } from "./_orchestrator.ts";

interface Input {
  /**
   * How many of the most recent bookmarks to read. Each one costs X API credits.
   * @default 10
   */
  max_results?: number;
  /**
   * Orchestrator folder holding the X_Granted_* assets; empty means the job's own folder
   * @default ""
   */
  assets_folder?: string;
}

interface Metrics {
  likes: number;
  reposts: number;
  replies: number;
}

interface Link {
  url: string;
  title: string;
  description: string;
}

interface Image {
  url: string;
  type: string;
  alt: string;
}

interface Quoted {
  author: string;
  text: string;
  url: string;
  links: Link[];
  images: Image[];
}

interface Candidate {
  id: string;
  url: string;
  author: string;
  text: string;
  created_at: string;
  metrics: Metrics;
  links: Link[];
  images: Image[];
  quoted?: Quoted;
  has_media: boolean;
}

interface Output {
  candidates: Candidate[];
  count: number;
}

interface XUrl {
  url: string;
  expanded_url?: string;
  unwound_url?: string;
  title?: string;
  description?: string;
  media_key?: string;
}

interface XPost {
  id: string;
  text: string;
  author_id?: string;
  created_at?: string;
  note_tweet?: { text?: string; entities?: { urls?: XUrl[] } };
  entities?: { urls?: XUrl[] };
  referenced_tweets?: { type: string; id: string }[];
  attachments?: { media_keys?: string[] };
  public_metrics?: { like_count?: number; retweet_count?: number; reply_count?: number };
}

interface XUser {
  id: string;
  username: string;
}

interface XMedia {
  media_key: string;
  type: string;
  url?: string;
  preview_image_url?: string;
  alt_text?: string;
}

const MAX_IMAGES_PER_POST = 4;

// Photos get a smaller rendition to keep image analysis cheap; videos and GIFs use their preview frame.
function imagesFor(p: XPost, media: Map<string, XMedia>): Image[] {
  const out: Image[] = [];
  for (const key of p.attachments?.media_keys ?? []) {
    const m = media.get(key);
    if (!m) continue;
    const raw = m.type === "photo" ? m.url : m.preview_image_url;
    if (!raw) continue;
    const url = m.type === "photo" ? `${raw}${raw.includes("?") ? "&" : "?"}name=small` : raw;
    out.push({ url, type: m.type, alt: m.alt_text ?? "" });
    if (out.length >= MAX_IMAGES_PER_POST) break;
  }
  return out;
}

const MAX_ALLOWED = 20;
const X_TIMEOUT_MS = 15_000;

const isMediaUrl = (u: XUrl) => Boolean(u.media_key) || /\/(photo|video)\/\d+$/.test(u.expanded_url ?? "");
const isPostUrl = (u: XUrl, postId?: string) => Boolean(postId) && new RegExp(`/status/${postId}(\\D|$)`).test(u.expanded_url ?? "");

// Replaces t.co short links with real URLs, drops media and quoted-post links, and returns link previews.
function readPost(p: XPost, quotedId?: string): { text: string; links: Link[]; hasMedia: boolean } {
  const urls = p.note_tweet?.entities?.urls ?? p.entities?.urls ?? [];
  let text = p.note_tweet?.text || p.text;
  const links: Link[] = [];
  let hasMedia = (p.attachments?.media_keys?.length ?? 0) > 0;
  for (const u of urls) {
    if (isMediaUrl(u)) {
      hasMedia = true;
      text = text.split(u.url).join("");
    } else if (isPostUrl(u, quotedId)) {
      text = text.split(u.url).join("");
    } else {
      const real = u.unwound_url || u.expanded_url || u.url;
      text = text.split(u.url).join(real);
      if (!links.some((l) => l.url === real)) links.push({ url: real, title: u.title ?? "", description: u.description ?? "" });
    }
  }
  return { text: text.trim(), links, hasMedia };
}

export default defineFunction({
  name: "read-x-bookmarks",
  description: "Read the user's most recent X bookmarks (OAuth 2.0 user token, rotating refresh token kept in an Orchestrator credential asset).",
  input: defineSchema<Input>(),
  output: defineSchema<Output>(),
  handler: async (input, ctx) => {
    const limit = Math.min(Math.max(Math.trunc(input.max_results ?? 10), 1), MAX_ALLOWED);
    const folder = input.assets_folder || "";

    const token = ctx.robot?.accessToken || process.env["UIPATH_ACCESS_TOKEN"] || "";
    if (!token) throw new FunctionError("Robot token unavailable — local dev: set UIPATH_ACCESS_TOKEN", { errorCode: "NO_ROBOT_TOKEN" });
    if (!ctx.platform) throw new FunctionError("Platform context unavailable", { errorCode: "NO_PLATFORM" });
    const orch = orchestrator(ctx.platform, token, ctx.robot?.key ?? "", folder);

    // X_Granted_OAuth: username = OAuth 2.0 client id, password = current refresh token.
    const [oauth, userId] = await Promise.all([readCredential(orch, "X_Granted_OAuth"), readAsset(orch, "X_Granted_UserId")]);

    const tokenRes = await fetch("https://api.x.com/2/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: oauth.password, client_id: oauth.username }),
      signal: AbortSignal.timeout(X_TIMEOUT_MS),
    });
    if (!tokenRes.ok) {
      const detail = await tokenRes.text();
      throw new FunctionError(
        `X token refresh failed (${tokenRes.status}): ${detail}. If the refresh token was revoked or already used, run the x-auth script again.`,
        { errorCode: "X_TOKEN_REFRESH_FAILED" },
      );
    }
    const tokens = (await tokenRes.json()) as { access_token: string; refresh_token?: string };

    // X rotates refresh tokens: the old one is now dead, so persist the new one before anything else can fail.
    if (tokens.refresh_token) {
      await updateCredential(orch, "X_Granted_OAuth", oauth.username, tokens.refresh_token);
    }

    const params = new URLSearchParams({
      max_results: String(Math.max(limit, 1)),
      "tweet.fields": "created_at,public_metrics,author_id,note_tweet,entities,referenced_tweets,attachments",
      expansions: "author_id,referenced_tweets.id,referenced_tweets.id.author_id,attachments.media_keys,referenced_tweets.id.attachments.media_keys",
      "user.fields": "username",
      "media.fields": "url,preview_image_url,type,alt_text",
    });
    const res = await fetch(`https://api.x.com/2/users/${encodeURIComponent(userId)}/bookmarks?${params}`, {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
      signal: AbortSignal.timeout(X_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new FunctionError(`X bookmarks request failed (${res.status}): ${await res.text()}`, { errorCode: "X_BOOKMARKS_FAILED" });
    }
    const body = (await res.json()) as { data?: XPost[]; includes?: { users?: XUser[]; tweets?: XPost[]; media?: XMedia[] } };
    const usernames = new Map((body.includes?.users ?? []).map((u) => [u.id, u.username]));
    const media = new Map((body.includes?.media ?? []).map((m) => [m.media_key, m]));
    const included = new Map((body.includes?.tweets ?? []).map((t) => [t.id, t]));
    const handle = (authorId?: string) => (authorId && usernames.get(authorId)) || "";
    const postUrl = (id: string, authorId?: string) => `https://x.com/${handle(authorId) || "i"}/status/${id}`;

    const candidates = (body.data ?? []).slice(0, limit).map((p): Candidate => {
      const quotedId = p.referenced_tweets?.find((r) => r.type === "quoted")?.id;
      const quotedPost = quotedId ? included.get(quotedId) : undefined;
      const own = readPost(p, quotedId);
      const candidate: Candidate = {
        id: p.id,
        url: postUrl(p.id, p.author_id),
        author: handle(p.author_id) ? `@${handle(p.author_id)}` : "",
        text: own.text,
        created_at: p.created_at ?? "",
        metrics: {
          likes: p.public_metrics?.like_count ?? 0,
          reposts: p.public_metrics?.retweet_count ?? 0,
          replies: p.public_metrics?.reply_count ?? 0,
        },
        links: own.links,
        images: imagesFor(p, media),
        has_media: own.hasMedia,
      };
      if (quotedPost) {
        const q = readPost(quotedPost);
        candidate.quoted = {
          author: handle(quotedPost.author_id) ? `@${handle(quotedPost.author_id)}` : "",
          text: q.text,
          url: postUrl(quotedPost.id, quotedPost.author_id),
          links: q.links,
          images: imagesFor(quotedPost, media),
        };
        candidate.has_media ||= q.hasMedia;
      }
      return candidate;
    });

    logger.info(`Read ${candidates.length} bookmarks (limit ${limit})`);
    return { candidates, count: candidates.length };
  },
});
