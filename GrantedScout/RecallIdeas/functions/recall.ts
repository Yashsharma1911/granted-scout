import { defineFunction, defineSchema, logger } from "@uipath/coded-functions-js-sdk";
import { readAsset, readOptionalAsset } from "./_helpers.ts";
import { github } from "./_github.ts";

interface Input {
  /** Most recent ideas to return */
  limit?: number;
  /**
   * Orchestrator folder holding the GitHub_Granted_* assets; empty means the job's own folder
   * @default ""
   */
  assets_folder?: string;
}

interface PastIdea {
  short_name: string;
  one_liner: string;
  category: string;
  date: string;
}

interface Output {
  past_ideas: PastIdea[];
  /** Lowercased names wrapped in "|", e.g. "|ledger|driftwatch|", for an exact-name repeat check */
  past_names: string;
  count: number;
  /** Set when the library could not be read; the night carries on without memory */
  warning: string;
  /** scout/profile.md from the live library: the builder's skills, time and limits */
  profile: string;
  /** scout/taste.md from the live library: projects the builder admires and why */
  taste: string;
}

const LIVE_BRANCH = "main";
const TEST_BRANCH = "catalog-test";
const MODE_ASSET = "Granted_Catalog_Mode";
const SETTINGS_MAX_CHARS = 8_000;

export default defineFunction({
  name: "recall-past-ideas",
  description: "List the ideas already filed in the Granted library, newest first, so tonight's scout can avoid repeating them.",
  input: defineSchema<Input>(),
  output: defineSchema<Output>(),
  handler: async (input, ctx) => {
    const limit = Math.max(1, Math.min(200, input.limit ?? 100));
    // Memory makes the night better but is not worth failing it over.
    try {
      const token = ctx.robot?.accessToken || process.env["UIPATH_ACCESS_TOKEN"] || "";
      if (!token || !ctx.platform) throw new Error("no robot token or platform context");
      const folder = input.assets_folder || "";
      const read = (name: string) => readAsset(ctx.platform!, token, ctx.robot?.key ?? "", folder, name);
      const [ghToken, owner, repo, modeAsset] = await Promise.all([
        read("GitHub_Granted_Token"),
        read("GitHub_Granted_Owner"),
        read("GitHub_Granted_Repo"),
        readOptionalAsset(ctx.platform, token, ctx.robot?.key ?? "", ctx.platform.folderKey, MODE_ASSET),
      ]);
      // Read the same library this deployment publishes to.
      const branch = modeAsset?.trim().toLowerCase() === "test" ? TEST_BRANCH : LIVE_BRANCH;
      const gh = github(ghToken, owner, repo);
      const manifest = await gh.readManifest(branch).catch((e) => {
        if (branch === TEST_BRANCH) return { ideas: [] };
        throw e;
      });
      const past = manifest.ideas
        .slice()
        .sort((a, b) => String(b.date).localeCompare(String(a.date)) || (Number(b.number) || 0) - (Number(a.number) || 0))
        .slice(0, limit)
        .map((e) => ({
          short_name: String(e.short_name ?? ""),
          one_liner: String(e.one_liner ?? "").slice(0, 280),
          category: String(e.category ?? ""),
          date: String(e.date ?? ""),
        }));
      const names = [...new Set(past.map((p) => p.short_name.trim().toLowerCase()).filter(Boolean))];
      // The builder's settings: a test deployment reads its own branch first so drafts can be tried without touching the live site.
      const setting = async (p: string) => (await gh.readText(p, branch).catch(() => null)) ?? (branch === LIVE_BRANCH ? null : await gh.readText(p, LIVE_BRANCH).catch(() => null));
      const [profile, taste] = await Promise.all([setting("scout/profile.md"), setting("scout/taste.md")]);
      logger.info(`Recalled ${past.length} past ideas from ${owner}/${repo}@${branch}; profile ${profile ? "found" : "missing"}, taste ${taste ? "found" : "missing"}`);
      return {
        past_ideas: past, past_names: `|${names.join("|")}|`, count: past.length, warning: "",
        profile: (profile ?? "").slice(0, SETTINGS_MAX_CHARS), taste: (taste ?? "").slice(0, SETTINGS_MAX_CHARS),
      };
    } catch (e) {
      const warning = `Could not read the library, so tonight's scout has no memory of past ideas: ${e instanceof Error ? e.message : String(e)}`;
      logger.warn(warning);
      return { past_ideas: [], past_names: "||", count: 0, warning, profile: "", taste: "" };
    }
  },
});
