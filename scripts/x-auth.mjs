#!/usr/bin/env node
// One-time X (Twitter) OAuth 2.0 login for Granted.
// Opens X in your browser, you approve read access to your bookmarks, and the script stores
// the resulting refresh token and your X user id as Orchestrator assets via the uip CLI.
// Tokens are never printed or written to disk.
//
// Usage: node scripts/x-auth.mjs --client-id <X_OAUTH2_CLIENT_ID> --folder <deployment folder, e.g. Shared/Granted> [--port 8765]
// Run it again whenever the night's status email says the X token was rejected.

import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const clientId = args["client-id"] || process.env.X_CLIENT_ID;
const folder = args.folder;
const port = Number(args.port || 8765);
const redirectUri = `http://127.0.0.1:${port}/callback`;
const scopes = "tweet.read users.read bookmark.read offline.access";

if (!clientId) {
  console.error("Missing --client-id (the OAuth 2.0 Client ID from your X app's Keys and tokens page).");
  process.exit(1);
}
if (!folder) {
  console.error("Missing --folder: the Orchestrator folder Granted is deployed in, e.g. --folder Shared/Granted.");
  process.exit(1);
}

const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const verifier = b64url(randomBytes(48));
const challenge = b64url(createHash("sha256").update(verifier).digest());
const state = b64url(randomBytes(16));

const uip = (...cmd) => JSON.parse(execFileSync("uip", [...cmd, "--output", "json"], { encoding: "utf8" }));

function credentialStoreKey() {
  const stores = uip("or", "credential-stores", "list").Data ?? [];
  const db = stores.find((s) => s.Type === "Database") ?? stores[0];
  if (!db) throw new Error("No Orchestrator credential store found");
  return db.Key;
}

function upsertAsset(name, type, value, description) {
  const existing = (uip("or", "assets", "list", "--folder-path", folder, "--name", name).Data ?? []).find((a) => a.Name === name);
  const common = ["--folder-path", folder, "-d", description];
  const store = type === "Credential" ? ["--credential-store-key", credentialStoreKey()] : [];
  const res = existing
    ? uip("or", "assets", "update", existing.Key, value, "--type", type, ...store, ...common)
    : uip("or", "assets", "create", name, value, "--type", type, ...store, ...common);
  if (res.Result !== "Success") throw new Error(`Saving ${name} failed: ${res.Message || JSON.stringify(res)}`);
  console.log(`${existing ? "Updated" : "Created"} asset ${name} in ${folder}`);
}

async function exchange(code) {
  const res = await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier }),
  });
  if (!res.ok) throw new Error(`Token exchange failed (${res.status}): ${await res.text()}`);
  return res.json();
}

async function me(accessToken) {
  const res = await fetch("https://api.x.com/2/users/me", { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`Reading your X user failed (${res.status}): ${await res.text()}`);
  return (await res.json()).data;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, redirectUri);
  if (url.pathname !== "/callback") return res.writeHead(404).end();
  try {
    if (url.searchParams.get("state") !== state) throw new Error("State mismatch; start again.");
    if (url.searchParams.get("error")) throw new Error(`X returned: ${url.searchParams.get("error")}`);
    const tokens = await exchange(url.searchParams.get("code"));
    if (!tokens.refresh_token) throw new Error("X did not return a refresh token; make sure offline.access is allowed.");
    const user = await me(tokens.access_token);
    upsertAsset("X_Granted_UserId", "Text", user.id, `X user id for @${user.username}`);
    upsertAsset("X_Granted_OAuth", "Credential", `${clientId}:${tokens.refresh_token}`, "X OAuth 2.0 client id : rotating refresh token (bookmark.read)");
    res.writeHead(200, { "Content-Type": "text/plain" }).end(`Done. Connected @${user.username}. You can close this tab.`);
    console.log(`Connected @${user.username} (id ${user.id}).`);
    server.close();
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/plain" }).end(String(err.message || err));
    console.error(err.message || err);
    server.close();
    process.exitCode = 1;
  }
});

server.listen(port, "127.0.0.1", () => {
  const auth = new URL("https://x.com/i/oauth2/authorize");
  auth.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: scopes,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  console.log("Opening X to approve access. If the browser does not open, visit:\n" + auth);
  const [cmd, ...pre] = process.platform === "darwin" ? ["open"] : process.platform === "win32" ? ["cmd", "/c", "start", '""'] : ["xdg-open"];
  spawn(cmd, [...pre, auth.toString()], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
});
