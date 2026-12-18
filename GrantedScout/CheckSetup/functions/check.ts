import { defineFunction, defineSchema, FunctionError, logger } from "@uipath/coded-functions-js-sdk";

interface Input {
  /**
   * Also require the X assets. The nightly flow leaves this off, because
   * XBookmarks reports a missing X login itself, in the status email.
   * @default false
   */
  check_x?: boolean;
}

interface Output {
  /** Who gets the morning brief and the status emails */
  email_to: string;
  /** The library's public address, linked from the brief */
  library_url: string;
  /** "live" files ideas on main; "test" on the catalog-test branch */
  catalog_mode: string;
}

interface RobotAsset {
  StringValue?: string;
  SecretValue?: string;
  CredentialUsername?: string;
  CredentialPassword?: string;
}

/* Every setting lives as an asset in the deployment's own folder. A missing
   one stops the night here, with the whole list, rather than three steps
   later with a stack trace. docs/SETUP.md explains each. The X assets are
   checked by XBookmarks itself, whose failure still gets a status email. */
const REQUIRED = ["Granted_Email_To", "GitHub_Granted_Token", "GitHub_Granted_Owner", "GitHub_Granted_Repo"];
const X_ASSETS = ["X_Granted_OAuth", "X_Granted_UserId"];

export default defineFunction({
  name: "check-setup",
  description: "Read the deployment's settings (who gets the brief, where the library lives) and fail early with a list of anything missing.",
  input: defineSchema<Input>(),
  output: defineSchema<Output>(),
  handler: async (input, ctx) => {
    const token = ctx.robot?.accessToken || process.env["UIPATH_ACCESS_TOKEN"] || "";
    if (!token || !ctx.platform) throw new FunctionError("Robot token or platform context unavailable (run as a deployed job)", { errorCode: "NO_CONTEXT" });
    const folderKey = ctx.platform.folderKey;
    if (!folderKey || !ctx.robot?.key) throw new FunctionError("The job's folder or robot is unknown (run as a deployed job)", { errorCode: "NO_CONTEXT" });
    const base = `${ctx.platform.baseUrl.replace(/\/+$/, "")}/${ctx.platform.orgId}/${ctx.platform.tenantId}/orchestrator_/odata`;

    const get = async (name: string): Promise<RobotAsset | null> => {
      const res = await fetch(`${base}/Assets/UiPath.Server.Configuration.OData.GetRobotAssetByNameForRobotKey`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-UIPATH-FolderKey": folderKey },
        body: JSON.stringify({ assetName: name, robotKey: ctx.robot!.key, supportsCredentialsProxyDisconnected: true }),
        signal: AbortSignal.timeout(8_000),
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new FunctionError(`Reading asset ${name} failed (${res.status}): ${await res.text()}`, { errorCode: "ASSET_READ_FAILED" });
      return (await res.json()) as RobotAsset;
    };
    const value = (a: RobotAsset | null) => (a?.StringValue ?? a?.SecretValue ?? a?.CredentialPassword ?? "").trim();

    const required = [...REQUIRED, ...(input.check_x ? X_ASSETS : [])];
    const names = [...required, "Granted_Library_Url", "Granted_Catalog_Mode"];
    const got = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await get(n)] as const)));
    const missing = required.filter((n) => !value(got[n]));
    if (missing.length) {
      throw new FunctionError(
        `Setup is incomplete: ${missing.join(", ")} ${missing.length > 1 ? "are" : "is"} missing from this deployment's folder. Run node scripts/settings.mjs --folder <this folder> (docs/SETUP.md, step 5).`,
        { errorCode: "SETUP_INCOMPLETE" },
      );
    }

    const owner = value(got["GitHub_Granted_Owner"]);
    const repo = value(got["GitHub_Granted_Repo"]);
    // GitHub Pages serves user repos at <owner>.github.io/<repo>/ (or at the root for a <owner>.github.io repo)
    const pages = repo.toLowerCase() === `${owner.toLowerCase()}.github.io` ? `https://${repo.toLowerCase()}/` : `https://${owner.toLowerCase()}.github.io/${repo}/`;
    const library = value(got["Granted_Library_Url"]) || pages;
    const mode = value(got["Granted_Catalog_Mode"]).toLowerCase() === "test" ? "test" : "live";
    logger.info(`Setup OK: brief to ${value(got["Granted_Email_To"]).replace(/^(.).*@/, "$1…@")}, library ${library}, mode ${mode}`);
    return { email_to: value(got["Granted_Email_To"]), library_url: library.endsWith("/") ? library : library + "/", catalog_mode: mode };
  },
});
