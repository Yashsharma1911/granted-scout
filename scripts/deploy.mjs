#!/usr/bin/env node
// Packs the GrantedScout solution, publishes it to your tenant and deploys it into a new folder,
// with its schedule set and the two connections it needs linked to ones you already have.
// Run it again with --upgrade to move an existing deployment to a new version.
//
// First install:
//   node scripts/deploy.mjs --gmail "<your Gmail connection name>" [options]
// Upgrade after pulling changes:
//   node scripts/deploy.mjs --upgrade [--name Granted]
//
// Options (defaults in brackets):
//   --name <deployment name>         [Granted]   also the folder it is deployed into
//   --parent <folder path>           [Shared]    the folder the deployment folder is created under
//   --gmail <connection name>                     required for a first install
//   --gmail-folder <folder path>     [Shared]    where that Gmail connection lives
//   --genai <connection name>        [UiPath GenAI Activities]
//   --genai-folder <folder path>     [Shared]
//   --days <days>                    [daily]     which days it runs: daily, MON, or MON,WED,FRI
//   --time <HH:MM>                   [02:00]     what time it starts on those days
//   --timezone <Windows time zone>   [India Standard Time]  e.g. "UTC", "Pacific Standard Time"
//   --paused                                     switch the trigger off after deploying (for a trial;
//                                                pass it on --upgrade too, or the upgrade may switch it back on)
//   --version <x.y.z>                [next patch after the newest published version, or 1.0.0]
//   --check                                      only build the package, to see that it builds: no login, nothing is published
//   --another                                    deploy a second, separate copy (needs a different --name)

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, readdirSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOLUTION = join(ROOT, "GrantedScout");
const PACKAGE = "GrantedScout";

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);

const name = opt("name", "Granted");
const parent = opt("parent", "Shared");
const upgrade = flag("upgrade");

function uip(...cmd) {
  let out;
  try {
    out = execFileSync("uip", [...cmd, "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  } catch (e) {
    out = e.stdout || "";
  }
  const res = JSON.parse(out.slice(out.indexOf("{")));
  if (res.Result !== "Success") throw new Error(`uip ${cmd.slice(0, 3).join(" ")} failed: ${res.Message || ""} ${res.Instructions || ""}`.trim());
  return res.Data;
}
const step = (s) => console.log(`\n» ${s}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function nextVersion() {
  const wanted = opt("version");
  if (wanted) return wanted;
  const rows = uip("solution", "packages", "list", "--limit", "200").filter((p) => p.Name === PACKAGE);
  const versions = rows.flatMap((p) => [p.Version, p.LatestVersion, ...(p.Versions || [])]).filter(Boolean);
  if (!versions.length) return "1.0.0";
  const newest = versions.map((v) => v.split(".").map(Number)).sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0];
  return `${newest[0]}.${newest[1]}.${newest[2] + 1}`;
}

function pauseTrigger(folder) {
  for (const t of uip("or", "triggers", "list", "--folder-path", folder, "--limit", "20")) {
    if (t.Enabled) uip("or", "triggers", "update", t.Key, "--folder-path", folder, "--disabled");
  }
}

// Quartz cron, as Orchestrator triggers use: every night by default; MON alone keeps it near $5 a month.
const DEFAULT_DAYS = "daily";
const DEFAULT_TZ = "India Standard Time";

function cron(time, days) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error(`--time must look like 02:00, not ${time}`);
  if (/^daily$/i.test(days)) return `0 ${+m[2]} ${+m[1]} 1/1 * ? *`;
  const list = days.toUpperCase().split(",").map((d) => d.trim());
  if (!list.every((d) => ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].includes(d))) throw new Error(`--days takes daily or day names like MON,WED,FRI, not ${days}`);
  return `0 ${+m[2]} ${+m[1]} ? * ${list.join(",")} *`;
}

try {
  const check = flag("check");
  if (!check && !upgrade && !opt("gmail")) throw new Error('Pass --gmail "<your Gmail connection name>" (Integration Service > Connections; docs/SETUP.md, step 3).');
  const schedule = cron(opt("time", "02:00"), opt("days", DEFAULT_DAYS));
  const version = check ? opt("version", "1.0.0") : nextVersion();
  const out = mkdtempSync(join(tmpdir(), "granted-"));

  // the functions compile against their own node_modules, which a fresh clone does not have
  for (const dir of readdirSync(SOLUTION)) {
    const p = join(SOLUTION, dir);
    if (existsSync(join(p, "package-lock.json")) && !existsSync(join(p, "node_modules"))) {
      step(`Installing ${dir}'s packages`);
      execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["ci", "--no-audit", "--no-fund"], { cwd: p, stdio: "inherit" });
    }
  }

  step(`Packing ${PACKAGE} ${version}`);
  // The editor keys the flow's functions by project id; a deployment finds them by name. Pack a copy that does.
  const copy = join(out, PACKAGE);
  cpSync(SOLUTION, copy, { recursive: true, filter: (p) => !/[\\/](\.uipath|userProfile)$/.test(p) });
  execFileSync(process.execPath, [join(ROOT, "tools/flowgen/keys.cjs"), copy, "name"], { stdio: "inherit" });
  execFileSync(process.execPath, [join(ROOT, "tools/flowgen/bindings.cjs"), copy], { stdio: ["ignore", "ignore", "inherit"] });
  uip("solution", "pack", copy, out, "-v", version);
  const zip = join(out, `${PACKAGE}_${version}.zip`);
  if (!existsSync(zip)) throw new Error(`pack did not write ${zip}`);
  if (check) {
    console.log(`\nThe package builds: ${zip}. Nothing was published.`);
    process.exit(0);
  }

  step("Publishing it to your tenant");
  uip("solution", "publish", zip, "--wait");

  if (upgrade) {
    step(`Upgrading deployment ${name}`);
    const res = uip("solution", "deploy", "upgrade", "--name", name, "--package-name", PACKAGE, "--version", version);
    console.log(`  ${res.Status}, ${res.ActivationStatus ?? res.DeploymentStatus}`);
    if (flag("paused")) pauseTrigger(`${parent}/${name}`);
    console.log(`\nDone: ${name} runs ${version}.`);
    process.exit(0);
  }

  step("Preparing the deployment settings");
  const config = join(out, "config.json");
  for (let i = 0; ; i++) {
    try {
      uip("solution", "deploy", "config", "get", PACKAGE, "--package-version", version, "--destination", config);
      break;
    } catch (e) {
      if (i >= 8) throw e;
      await sleep(15_000); // a fresh package takes a moment to become readable
    }
  }
  uip("solution", "deploy", "config", "link", config, "Gmail", "--name", opt("gmail"), "--folder-path", opt("gmail-folder", "Shared"));
  uip("solution", "deploy", "config", "link", config, "UiPath GenAI Activities", "--name", opt("genai", "UiPath GenAI Activities"), "--folder-path", opt("genai-folder", "Shared"));
  const trigger = JSON.parse(readFileSync(config, "utf8")).resources.find((r) => r.kind === "trigger").name;
  uip("solution", "deploy", "config", "set", config, trigger, "cronExpression", schedule);
  uip("solution", "deploy", "config", "set", config, trigger, "timeZoneId", opt("timezone", DEFAULT_TZ));
  uip("solution", "deploy", "config", "set", config, trigger, "enabled", "true");

  step(`Deploying into ${parent}/${name}`);
  const res = uip("solution", "deploy", "run", "--name", name, "--package-name", PACKAGE, "--package-version", version, "--folder-name", name, "--parent-folder-path", parent, "--config-file", config, "--timeout", "900", ...(flag("another") ? ["--yes"] : []));
  if (res.ActivationStatus !== "SuccessfulActivate") {
    console.log(JSON.stringify(res, null, 2));
    throw new Error("The deployment is installed but not active; see NextSteps above (docs/TROUBLESHOOTING.md).");
  }
  // The deploy turns the trigger on whatever the config says, so a trial deployment pauses it afterwards.
  if (flag("paused")) pauseTrigger(res.FolderPath);
  console.log(`\nDone: ${name} ${version} is live in ${res.FolderPath}. Runs ${/^daily$/i.test(opt("days", DEFAULT_DAYS)) ? "every day" : "on " + opt("days", DEFAULT_DAYS)} at ${opt("time", "02:00")} ${opt("timezone", DEFAULT_TZ)}${flag("paused") ? " (paused)" : ""}.`);
  console.log(`Next: node scripts/settings.mjs --folder "${res.FolderPath}" (docs/SETUP.md, step 5).`);
} catch (err) {
  console.error(`\n${err.message || err}`);
  process.exitCode = 1;
}
