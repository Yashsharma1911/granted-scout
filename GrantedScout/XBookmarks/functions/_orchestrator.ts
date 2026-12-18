import { FunctionError } from "@uipath/coded-functions-js-sdk";

interface Platform {
  baseUrl: string;
  orgId: string;
  tenantId: string;
  folderKey?: string | null;
}

export interface Orch {
  odata: string;
  headers: Record<string, string>;
  robotKey: string;
  folderPath: string;
}

interface RobotAsset {
  SecretValue?: string;
  StringValue?: string;
  CredentialUsername?: string;
  CredentialPassword?: string;
}

interface AssetRow {
  Id: number;
  Name: string;
  ValueScope?: string;
  ValueType?: string;
  CredentialStoreId?: number | null;
}

// An empty folderPath means the job's own folder, where a deployment keeps its X_Granted_* assets.
export function orchestrator(platform: Platform, token: string, robotKey: string, folderPath: string): Orch {
  const base = platform.baseUrl.replace(/\/+$/, "");
  if (!folderPath && !platform.folderKey) throw new FunctionError("The job's folder is unknown, so pass assets_folder", { errorCode: "NO_FOLDER" });
  return {
    odata: `${base}/${platform.orgId}/${platform.tenantId}/orchestrator_/odata`,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(folderPath ? { "X-UIPATH-FolderPath-Encoded": encodeFolderPath(folderPath) } : { "X-UIPATH-FolderKey": platform.folderKey! }),
    },
    robotKey,
    folderPath: folderPath || "the job's folder",
  };
}

// Secret and credential values are only released by the per-robot endpoint.
async function robotAsset(orch: Orch, name: string): Promise<RobotAsset> {
  if (!orch.robotKey) throw new FunctionError(`Cannot read asset ${name}: no robot key (run as a deployed job)`, { errorCode: "NO_ROBOT_KEY" });
  const res = await fetch(`${orch.odata}/Assets/UiPath.Server.Configuration.OData.GetRobotAssetByNameForRobotKey`, {
    method: "POST",
    headers: orch.headers,
    body: JSON.stringify({ assetName: name, robotKey: orch.robotKey, supportsCredentialsProxyDisconnected: true }),
    signal: AbortSignal.timeout(8_000),
  });
  if (res.status === 404) {
    throw new FunctionError(`Asset ${name} was not found in ${orch.folderPath}. Create it there (see docs/SETUP.md).`, { errorCode: "ASSET_NOT_FOUND" });
  }
  if (!res.ok) {
    throw new FunctionError(`Reading asset ${name} in ${orch.folderPath} failed (${res.status}): ${await res.text()}`, { errorCode: "ASSET_READ_FAILED" });
  }
  return (await res.json()) as RobotAsset;
}

export async function readAsset(orch: Orch, name: string): Promise<string> {
  const asset = await robotAsset(orch, name);
  const value = asset.SecretValue || asset.StringValue || asset.CredentialPassword || "";
  if (!value) throw new FunctionError(`Asset ${name} has no value`, { errorCode: "ASSET_EMPTY" });
  return value;
}

export async function readCredential(orch: Orch, name: string): Promise<{ username: string; password: string }> {
  const asset = await robotAsset(orch, name);
  if (!asset.CredentialUsername || !asset.CredentialPassword) {
    throw new FunctionError(`Credential asset ${name} is missing its username or password`, { errorCode: "ASSET_EMPTY" });
  }
  return { username: asset.CredentialUsername, password: asset.CredentialPassword };
}

export async function updateCredential(orch: Orch, name: string, username: string, password: string): Promise<void> {
  const escaped = name.replace(/'/g, "''");
  const list = await fetch(`${orch.odata}/Assets?$filter=${encodeURIComponent(`Name eq '${escaped}'`)}`, {
    headers: orch.headers,
    signal: AbortSignal.timeout(8_000),
  });
  if (!list.ok) throw new FunctionError(`Looking up asset ${name} failed (${list.status}): ${await list.text()}`, { errorCode: "ASSET_LOOKUP_FAILED" });
  const row = ((await list.json()) as { value?: AssetRow[] }).value?.[0];
  if (!row) throw new FunctionError(`Asset ${name} not found in ${orch.folderPath}`, { errorCode: "ASSET_NOT_FOUND" });

  const res = await fetch(`${orch.odata}/Assets(${row.Id})`, {
    method: "PUT",
    headers: orch.headers,
    body: JSON.stringify({
      Id: row.Id,
      Name: row.Name,
      ValueScope: row.ValueScope ?? "Global",
      ValueType: "Credential",
      CredentialUsername: username,
      CredentialPassword: password,
      CredentialStoreId: row.CredentialStoreId ?? null,
    }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) {
    throw new FunctionError(
      `Saving the rotated X refresh token to ${name} failed (${res.status}): ${await res.text()}. The previous token is no longer valid; run the x-auth script again after fixing asset permissions.`,
      { errorCode: "ASSET_UPDATE_FAILED" },
    );
  }
}

// Orchestrator's encoded folder header is base64 of the UTF-16LE folder path.
function encodeFolderPath(path: string): string {
  const bytes = new Uint8Array(path.length * 2);
  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i);
    bytes[i * 2] = code & 0xff;
    bytes[i * 2 + 1] = code >> 8;
  }
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
