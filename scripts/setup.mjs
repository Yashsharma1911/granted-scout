#!/usr/bin/env node
// One command from a fresh clone to a first sample run. It:
//   1. finds your Gmail and GenAI Activities connections in Integration Service
//   2. creates your idea library on GitHub from site/ and switches on Pages (needs the gh CLI;
//      without it, it tells you what to click)
//   3. deploys Granted into Shared/Granted, with the schedule paused
//   4. saves your settings (it asks for your email and the GitHub token)
//   5. starts a sample run, which uses built-in bookmarks, so X is not needed yet
// Reading your real X bookmarks and switching the schedule on come after: see the end of the output.
//
// Usage: node scripts/setup.mjs [--repo granted-library] [any deploy.mjs option, e.g. --days MON --time 07:00,
//        or --name GrantedTrial to deploy into Shared/GrantedTrial instead of Shared/Granted]
// Safe to run again: steps that are already done are skipped.

import { execFileSync, spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { existsSync, cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CONNECTIONS_FOLDER = "Shared";

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};
// --name and --parent also go to deploy.mjs, which deploys into <parent>/<name>
const FOLDER = `${opt("parent", "Shared")}/${opt("name", "Granted")}`;
// everything except --repo goes on to deploy.mjs
const deployArgs = argv.filter((a, i) => a !== "--repo" && argv[i - 1] !== "--repo");

const rl = createInterface({ input: process.stdin, output: process.stdout });
const step = (n, s) => console.log(`\n── ${n}. ${s}`);

function uip(...cmd) {
  let out;
  try {
    out = execFileSync("uip", [...cmd, "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch (e) {
    out = e.stdout || "{}";
  }
  const res = JSON.parse(out.slice(out.indexOf("{")) || "{}");
  if (res.Result !== "Success") throw new Error(`uip ${cmd.slice(0, 3).join(" ")} failed: ${res.Message || "no answer"}`);
  return res.Data;
}

const has = (bin, ...args) => spawnSync(bin, args, { stdio: "ignore" }).status === 0;
const sh = (bin, args, cwd) => execFileSync(bin, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const node = (script, args) => {
  rl.pause();
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", script), ...args], { stdio: "inherit" });
  rl.resume();
  if (r.status !== 0) throw new Error(`${script} stopped. Fix what it says, then run setup.mjs again: finished steps are skipped.`);
};

async function pick(kind, rows) {
  if (rows.length === 1) return rows[0];
  console.log(`  More than one ${kind} connection:`);
  rows.forEach((r, i) => console.log(`   ${i + 1}. ${r.Name}`));
  const n = Number(await rl.question(`  Which one? [1-${rows.length}] `));
  if (!rows[n - 1]) throw new Error("No connection picked.");
  return rows[n - 1];
}

try {
  step(1, "Checking your UiPath login and connections");
  if (!has("uip", "login", "status")) throw new Error("The UiPath CLI isn't installed or logged in. Run: npm install -g @uipath/cli && uip login");
  const conns = uip("is", "connections", "list", "--folder-path", CONNECTIONS_FOLDER).filter((c) => c.State === "Enabled");
  const gmails = conns.filter((c) => c.ConnectorKey === "uipath-google-gmail");
  const genais = conns.filter((c) => c.ConnectorKey === "uipath-uipath-airdk");
  const missing = [!gmails.length && "Gmail", !genais.length && "UiPath GenAI Activities"].filter(Boolean);
  if (missing.length) {
    throw new Error(
      `Missing in Integration Service > Connections (${CONNECTIONS_FOLDER} folder): ${missing.join(" and ")}.\n` +
        "Add it with Add connection, sign in, then run this again (docs/SETUP.md, step 3)."
    );
  }
  const gmail = await pick("Gmail", gmails);
  const genai = await pick("GenAI Activities", genais);
  console.log(`  Gmail: ${gmail.Name}\n  GenAI Activities: ${genai.Name}`);

  step(2, "Your idea library on GitHub");
  const repo = opt("repo", "granted-library");
  let owner;
  if (has("gh", "auth", "status")) {
    owner = sh("gh", ["api", "user", "-q", ".login"]);
    if (has("gh", "repo", "view", `${owner}/${repo}`)) {
      console.log(`  ${owner}/${repo} already exists; using it.`);
    } else {
      const dir = join(mkdtempSync(join(tmpdir(), "granted-library-")), repo);
      cpSync(join(ROOT, "site"), dir, { recursive: true });
      sh("git", ["init", "-q", "-b", "main"], dir);
      sh("git", ["add", "."], dir);
      sh("git", ["-c", "user.name=Granted", "-c", "user.email=granted@users.noreply.github.com", "commit", "-q", "-m", "Start my Granted library"], dir);
      sh("gh", ["repo", "create", `${owner}/${repo}`, "--public", "--description", "Startup ideas my Granted scout found", "--source", ".", "--remote", "origin", "--push"], dir);
      console.log(`  Created ${owner}/${repo}.`);
    }
    try {
      sh("gh", ["api", "-X", "POST", `repos/${owner}/${repo}/pages`, "-f", "source[branch]=main", "-f", "source[path]=/"]);
      console.log(`  GitHub Pages is on: https://${owner.toLowerCase()}.github.io/${repo}/ (live in a minute or two)`);
    } catch {
      console.log("  GitHub Pages was already on.");
    }
  } else {
    console.log(
      "  The GitHub CLI (gh) isn't installed or logged in, so do this part by hand (docs/SETUP.md, step 2):\n" +
        `  create a public repo named ${repo}, copy site/ into it, push, and switch on Settings > Pages (branch main, folder /).`
    );
    owner = (await rl.question("  Your GitHub user or organisation: ")).trim();
    await rl.question("  Press Enter when the repo is pushed and Pages is on. ");
  }

  console.log(
    "\n  Now make a token the scout can publish with. Open:\n" +
      "    https://github.com/settings/personal-access-tokens/new\n" +
      `  Repository access: Only select repositories > ${repo}.  Permissions: Contents > Read and write.\n` +
      "  Generate it and keep the page open: step 4 asks you to paste it (nothing shows as you type)."
  );
  await rl.question("  Press Enter when you have the token. ");

  step(3, `Deploying Granted into ${FOLDER} (schedule paused)`);
  const deployed = (() => {
    try {
      return uip("or", "processes", "list", "--folder-path", FOLDER, "--limit", "50").some((p) => p.Name === "GrantedFlow");
    } catch {
      return false;
    }
  })();
  if (deployed) console.log(`  Already deployed in ${FOLDER}; skipping. (To update it: node scripts/deploy.mjs --upgrade)`);
  else {
    const extra = deployArgs.includes("--paused") ? deployArgs : [...deployArgs, "--paused"];
    node("deploy.mjs", ["--gmail", gmail.Name, "--gmail-folder", CONNECTIONS_FOLDER, "--genai", genai.Name, "--genai-folder", CONNECTIONS_FOLDER, ...extra]);
  }

  step(4, "Saving your settings");
  const email = (await rl.question("  Email address for the morning brief: ")).trim();
  if (!email) throw new Error("An email address is needed.");
  node("settings.mjs", ["--folder", FOLDER, "--email", email, "--owner", owner, "--repo", repo]);

  step(5, "Starting a sample run");
  node("run-now.mjs", ["--folder", FOLDER, "--samples"]);

  console.log(`
All set. In about 15 minutes ${email} gets the brief, and the idea appears on the
catalog-test branch of ${owner}/${repo} (sample runs never touch your public site).

When you're ready for the real thing:
  • Read your own X bookmarks:  node scripts/x-auth.mjs --client-id <your X client id> --folder ${FOLDER}
    (docs/SETUP.md, step 6, including the one-time permission the robot needs)
  • Switch the schedule on:     Orchestrator > ${FOLDER} > Triggers > GrantedFlow_TimeTrigger > Enable
  • Or run it once now:         node scripts/run-now.mjs --folder ${FOLDER}`);
} catch (err) {
  console.error(`\n${err.message || err}`);
  process.exitCode = 1;
} finally {
  rl.close();
}
