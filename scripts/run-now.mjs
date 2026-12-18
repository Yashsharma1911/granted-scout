#!/usr/bin/env node
// Starts one Granted run now instead of waiting for the schedule.
//
// Usage: node scripts/run-now.mjs --folder <deployment folder, e.g. Shared/Granted> [--samples]
//   --samples  use the built-in sample bookmarks instead of reading X, and file the result on
//              the catalog-test branch, never main (a safe first run)

import { execFileSync } from "node:child_process";

const argv = process.argv.slice(2);
const folder = argv[argv.indexOf("--folder") + 1];
if (!argv.includes("--folder") || !folder || folder.startsWith("--")) {
  console.error("Missing --folder: the Orchestrator folder Granted is deployed in, e.g. --folder Shared/Granted.");
  process.exit(1);
}
const samples = argv.includes("--samples");

const uip = (...cmd) => {
  const res = JSON.parse(execFileSync("uip", [...cmd, "--output", "json"], { encoding: "utf8" }));
  if (res.Result !== "Success") throw new Error(res.Message || JSON.stringify(res));
  return res.Data;
};

try {
  const flow = uip("or", "processes", "list", "--folder-path", folder, "--limit", "50").find((p) => p.Name === "GrantedFlow");
  if (!flow) throw new Error(`No GrantedFlow process in ${folder}. Is that the folder you deployed into?`);
  const job = uip("or", "jobs", "start", flow.Key, "--folder-path", folder, "--input-arguments", JSON.stringify({ useSamples: samples })).Jobs[0];
  console.log(`Started ${samples ? "a sample" : "a live"} run (job ${job.Key}).`);
  console.log("It takes about 15 minutes. Follow it in Orchestrator > Maestro > Instances; the brief or a status email arrives at the end.");
} catch (err) {
  console.error(err.message || err);
  process.exitCode = 1;
}
