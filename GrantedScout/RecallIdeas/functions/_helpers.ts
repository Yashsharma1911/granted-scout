import { FunctionError } from "@uipath/coded-functions-js-sdk";

interface Platform {
  baseUrl: string;
  orgId: string;
  tenantId: string;
  folderKey?: string | null;
}

interface RobotAsset {
  ValueType?: string;
  StringValue?: string;
  SecretValue?: string;
  CredentialPassword?: string;
}

// Secret asset values are only released by the per-robot endpoint, so every asset is read through it.
// An empty folderPath reads from the job's own folder, where a deployment keeps its Granted_* assets.
export async function readAsset(platform: Platform, token: string, robotKey: string, folderPath: string, name: string): Promise<string> {
  if (!robotKey) throw new FunctionError(`Cannot read asset ${name}: no robot key (run as a deployed job)`, { errorCode: "NO_ROBOT_KEY" });
  const base = platform.baseUrl.replace(/\/+$/, "");
  const res = await fetch(
    `${base}/${platform.orgId}/${platform.tenantId}/orchestrator_/odata/Assets/UiPath.Server.Configuration.OData.GetRobotAssetByNameForRobotKey`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...folderHeader(platform, folderPath),
      },
      body: JSON.stringify({ assetName: name, robotKey, supportsCredentialsProxyDisconnected: true }),
      signal: AbortSignal.timeout(8_000),
    },
  );
  if (res.status === 404) {
    throw new FunctionError(`Asset ${name} was not found in ${folderPath ? `folder ${folderPath}` : "the job's folder"}. Create it there (see docs/SETUP.md).`, { errorCode: "ASSET_NOT_FOUND" });
  }
  if (!res.ok) {
    throw new FunctionError(`Reading asset ${name} in ${folderPath ? `folder ${folderPath}` : "the job's folder"} failed (${res.status}): ${await res.text()}`, { errorCode: "ASSET_READ_FAILED" });
  }
  const asset = (await res.json()) as RobotAsset;
  const value = asset.SecretValue || asset.StringValue || asset.CredentialPassword || "";
  if (!value) throw new FunctionError(`Asset ${name} has no value`, { errorCode: "ASSET_EMPTY" });
  return value;
}

// An asset in the job's own folder that may not exist: null when it is missing, an error for anything else,
// so a permissions problem never silently changes behaviour.
export async function readOptionalAsset(platform: Platform, token: string, robotKey: string, folderKey: string | null, name: string): Promise<string | null> {
  if (!robotKey || !folderKey) return null;
  const base = platform.baseUrl.replace(/\/+$/, "");
  const res = await fetch(
    `${base}/${platform.orgId}/${platform.tenantId}/orchestrator_/odata/Assets/UiPath.Server.Configuration.OData.GetRobotAssetByNameForRobotKey`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-UIPATH-FolderKey": folderKey },
      body: JSON.stringify({ assetName: name, robotKey, supportsCredentialsProxyDisconnected: true }),
      signal: AbortSignal.timeout(8_000),
    },
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new FunctionError(`Reading asset ${name} in the job's folder failed (${res.status}): ${await res.text()}`, { errorCode: "ASSET_READ_FAILED" });
  }
  const asset = (await res.json()) as RobotAsset;
  return asset.StringValue ?? asset.SecretValue ?? null;
}

function folderHeader(platform: Platform, folderPath: string): Record<string, string> {
  if (folderPath) return { "X-UIPATH-FolderPath-Encoded": encodeFolderPath(folderPath) };
  if (!platform.folderKey) throw new FunctionError("The job's folder is unknown, so pass assets_folder", { errorCode: "NO_FOLDER" });
  return { "X-UIPATH-FolderKey": platform.folderKey };
}

// Orchestrator's encoded folder header is base64 of the UTF-16LE folder path.
function encodeFolderPath(path: string): string {
  const bytes = new Uint8Array(path.length * 2);
  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i);
    bytes[i * 2] = code & 0xff;
    bytes[i * 2 + 1] = code >> 8;
  }
  return bytesToBase64(bytes);
}

export function toBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
