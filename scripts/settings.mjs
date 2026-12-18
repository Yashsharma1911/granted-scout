#!/usr/bin/env node
// Saves Granted's settings as Orchestrator assets in the folder Granted is deployed in.
// It asks for each value; the GitHub token is typed without echo and never printed or written to disk.
// Run it again to change a value: existing assets are updated, and pressing Enter keeps the current one.
//
// Usage: node scripts/settings.mjs --folder <deployment folder, e.g. Shared/Granted> [--test]
//          [--email <address>] [--owner <GitHub user or org>] [--repo <library repo>]
//   --test  files ideas on the catalog-test branch instead of main (for a trial deployment)
//   --email, --owner, --repo  save that value without asking (setup.mjs passes what it already knows)

import { createInterface } from "node:readline";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const folder = args[args.indexOf("--folder") + 1];
if (!args.includes("--folder") || !folder || folder.startsWith("--")) {
  console.error("Missing --folder: the Orchestrator folder Granted is deployed in, e.g. --folder Shared/Granted.");
  process.exit(1);
}
const test = args.includes("--test");
const preset = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : "";
};

const uip = (...cmd) => JSON.parse(execFileSync("uip", [...cmd, "--output", "json"], { encoding: "utf8" }));

function existing(name) {
  return (uip("or", "assets", "list", "--folder-path", folder, "--name", name).Data ?? []).find((a) => a.Name === name);
}

function credentialStoreKey() {
  const stores = uip("or", "credential-stores", "list").Data ?? [];
  const db = stores.find((s) => s.Type === "Database") ?? stores[0];
  if (!db) throw new Error("No Orchestrator credential store found");
  return db.Key;
}

function save(name, type, value, description) {
  const found = existing(name);
  const common = ["--folder-path", folder, "-d", description];
  const store = type === "Secret" ? ["--credential-store-key", credentialStoreKey()] : [];
  const res = found
    ? uip("or", "assets", "update", found.Key, value, "--type", type, ...store, ...common)
    : uip("or", "assets", "create", name, value, "--type", type, ...store, ...common);
  if (res.Result !== "Success") throw new Error(`Saving ${name} failed: ${res.Message || JSON.stringify(res)}`);
  console.log(`  ${found ? "Updated" : "Created"} ${name}`);
}

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
let muted = false;
rl._writeToOutput = (s) => { if (!muted || s.includes("\n")) rl.output.write(muted ? "\n" : s); };
const ask = (q, { secret = false } = {}) =>
  new Promise((done) => {
    rl.question(q, (a) => { muted = false; done(a.trim()); });
    muted = secret;
  });

const SETTINGS = [
  { name: "Granted_Email_To", type: "Text", preset: preset("--email"), q: "Email address for the morning brief", desc: "Who gets Granted's morning brief and status emails" },
  { name: "GitHub_Granted_Owner", type: "Text", preset: preset("--owner"), q: "GitHub user or organisation that owns your library repo", desc: "Owner of the Granted library repo" },
  { name: "GitHub_Granted_Repo", type: "Text", preset: preset("--repo"), q: "Library repo name (e.g. granted-library)", desc: "Name of the Granted library repo" },
  { name: "GitHub_Granted_Token", type: "Secret", secret: true, q: "GitHub fine-grained token with Contents: read and write on that repo (input hidden)", desc: "GitHub token Granted publishes with" },
  { name: "Granted_Library_Url", type: "Text", optional: true, q: "Library URL, only if you use a custom domain (Enter to skip)", desc: "Public address of the library, when not <owner>.github.io/<repo>" },
];

try {
  console.log(`Saving Granted settings in ${folder}${test ? " (test mode)" : ""}.`);
  for (const s of SETTINGS) {
    if (s.preset) {
      save(s.name, s.type, s.preset, s.desc);
      continue;
    }
    const had = existing(s.name);
    const hint = had ? (s.secret ? " [set; Enter keeps it]" : " [Enter keeps the current value]") : "";
    const value = await ask(`${s.q}${hint}: `, { secret: s.secret });
    if (!value) {
      if (!had && !s.optional) throw new Error(`${s.name} is required`);
      continue;
    }
    save(s.name, s.type, value, s.desc);
  }
  save("Granted_Catalog_Mode", "Text", test ? "test" : "live", "live files ideas on main; test on the catalog-test branch");
  console.log("Done. Next: connect X with scripts/x-auth.mjs (docs/SETUP.md, step 6).");
} catch (err) {
  console.error(err.message || err);
  process.exitCode = 1;
} finally {
  rl.close();
}
