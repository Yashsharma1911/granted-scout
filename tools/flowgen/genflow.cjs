/* Builds GrantedFlow.flow, the nightly pipeline, from the solution's own
   agents and functions.

   The step scripts live in scripts/ and run behind a small adapter that maps
   their variable names onto the flow's node outputs. An agent that fails is
   retried once after 30 s, drawn as steps: a hiccup counter, a 30 s wait, and
   the same agent again.

   The six agent steps are inline agents: their prompt, model and settings live
   in GrantedFlow/<uuid>/agent.json, and their nodes (with the Researchers' Web
   Summary tool) are carried over from the existing file untouched. So are the
   CLI-owned Gmail nodes, except for the address. The flow file is therefore
   also an input: never delete it.

     node genflow.cjs <this dir> <flowFile> build    nodes, edges, bindings
     node genflow.cjs <this dir> <flowFile> layout   lanes + coloured notes (run after `flow format`)

   reg/ holds `uip maestro flow registry get <type> --local` for every node
   type used; tools/build-flow.sh refreshes it. */
const fs = require("fs");
const [SP, FLOW, STEP] = process.argv.slice(2);
/* An in-solution function is keyed by its process name, not by the
   project id the registry reports: that is how a solution deploy resolves it
   to the copy in the deployment's folder ("Undefined process" otherwise). */
const reg = (t) => {
  const n = JSON.parse(fs.readFileSync(`${SP}/reg/${t}.json`, "utf8")).Data.Node;
  const b = n.model && n.model.bindings;
  if (b && b.resource === "process") b.resourceKey = b.values.find((v) => v.name === "name").default;
  return n;
};
const src = (n) => fs.readFileSync(`${SP}/scripts/${n}.js`, "utf8").trim();
const flow = JSON.parse(fs.readFileSync(FLOW, "utf8"));
const save = () => fs.writeFileSync(FLOW, JSON.stringify(flow, null, 2) + "\n");

// The solution's own functions, found by name in reg/ (their node types carry project ids).
const byName = {};
for (const file of fs.readdirSync(`${SP}/reg`)) {
  if (!/^uipath\.core\.function\./.test(file)) continue;
  const n = JSON.parse(fs.readFileSync(`${SP}/reg/${file}`, "utf8")).Data.Node;
  byName[String(n.description).replace(/^\(In-solution\)\s*/, "")] = n.nodeType;
}
const NAMES = { setup: "CheckSetup", bookmarks: "XBookmarks", recall: "RecallIdeas", signals: "InvestorSignals", publish: "PublishToGitHub" };
const T = Object.fromEntries(Object.entries(NAMES).map(([k, name]) => {
  if (!byName[name]) throw new Error(`no ${name} in reg/: run tools/build-flow.sh, which refreshes it`);
  return [k, byName[name]];
}));
const AGENTS = ["ideate", "research1", "judgeDraft", "research2", "ventureScout", "buildTool"];
const TOOLS = { research1Tool: "research1", research2Tool: "research2" };
const EMAIL = { brief: "emailMorningBrief1", status: "emailStatus1" };

/* ---- the canvas: one lane per job, left to right ------------------------
   [col, row] per node. Row 0 is the happy path, rows 1-2 the retry loops,
   row 4 the "something went wrong" lane. */
const COL = 176, ROW = 176, Y0 = 0;
const PLACE = {
  nightly: [0, 0], checkSetup: [1, 0], setupFailed: [1, 1.3], endSetup: [2, 1.3], sampleMode: [1, 0], loadSamples: [2, -1], readBookmarks: [2, 0],
  recallIdeas: [3, 0], noMemory: [3, 1], readSignals: [4, 0], noSignals: [4, 1],
  scoutInputs: [4.1, 0], ideate: [4.2, 0], research1: [4.4, 0], judgeDraft: [4.6, 0], research2: [4.8, 0],
  ventureScout: [4, 0], ventureHiccup: [5, 1], ventureTryAgain: [6, 1], ventureWait: [5, 2], ventureDone: [6, 0],
  projectScout: [7, 0], projectHiccup: [8, 1], projectTryAgain: [9, 1], projectWait: [8, 2],
  pickLead: [10, 0], anyPick: [11, 0],
  rankFallback: [12, 1], backupHiccup: [13, 2], backupTryAgain: [14, 2], backupWait: [13, 3],
  checkRepeat: [15, 0], winner: [16, 0],
  buildInputs: [16.5, 0], buildTool: [17, 0], buildHiccup: [18, 1], buildTryAgain: [19, 1], buildWait: [18, 2],
  validate: [18, 0], valid: [19, 0], retry: [19, -1],
  runner: [20, 0], buildRunner: [21, 0], runnerHiccup: [22, 1], runnerTryAgain: [23, 1], runnerWait: [22, 2],
  validateRunner: [22, 0],
  publish: [24, 0], composeBrief: [25, 0], [EMAIL.brief]: [26, 0], endDone: [27, 0],
  composeStatus: [24, 4.6], [EMAIL.status]: [26, 4.6], endStatus: [27, 4.6],
};
for (const [id, p] of Object.entries(PLACE)) if (p[0] >= 4 && !["readSignals", "noSignals", "scoutInputs", "ideate", "research1", "judgeDraft", "research2"].includes(id)) p[0] += 1;
// the setup check comes first: everything after it moves one column right
for (const [id, p] of Object.entries(PLACE)) if (p[0] >= 1 && !["checkSetup", "setupFailed", "endSetup"].includes(id)) p[0] += 1;
/* The public flow scouts ventures only: no project scout, no backup scout, no
   runner-up prototype. Most of their steps are still described below (and in the
   personal two-track flow this was copied from); DROP removes them, and the
   columns close up. */
const DROP = new Set(["projectScout", "projectHiccup", "projectTryAgain", "projectWait", "rankFallback", "backupHiccup", "backupTryAgain", "backupWait",
  "runner", "buildRunner", "runnerHiccup", "runnerTryAgain", "runnerWait", "validateRunner"]);
for (const id of DROP) delete PLACE[id];
const COLS = [...new Set(Object.values(PLACE).map((p) => p[0]))].sort((a, b) => a - b);
const col = (c) => { let i = COLS.findIndex((x) => x >= c); return i < 0 ? COLS.length : i; };
const LANES_WIDE = [
  ["laneGather", "blue", [0, 4.65], [-1, 1.6], "1 · GATHER", "Runs on its schedule (every night at 2:00 IST by default). Checks the setup (who gets the brief, where the library lives), then reads your newest X bookmarks (or the built-in samples when useSamples is on), recalls the ideas already in your library plus your profile and taste, and reads what investors say they want built (YC's Requests for Startups and a16z's Big Ideas). If the setup is incomplete, the run stops here and says what is missing."],
  ["laneScout", "yellow", [5.2, 18], [-1, 2], "2 · SCOUT", "A fixed pipeline, so the flow and not the model decides how much research happens. VentureIdeate writes 6-8 candidates and shortlists three, each with three research questions. Researcher answers those nine in one parallel batch of web lookups. VentureJudge red-teams and scores them, picks one and proposes one sharpening change; Researcher tests it with two more lookups; VentureJudge re-scores on that evidence and writes the brief. The final judgement retries once after 30 s. Then: is the pick already in the library, and is it worth building?"],
  ["laneBuild", "green", [18.5, 25], [-1, 2], "3 · BUILD", "ToolBuilder turns the lead idea into a one-file prototype; it is checked (complete HTML, no network calls, under 60 KB) and rebuilt once if it fails. The build retries once after 30 s."],
  ["lanePublish", "white", [26, 29], [-1, 1], "4 · PUBLISH & EMAIL", "Publishes the prototype and the brief to GitHub Pages, writes the founder brief and emails it to you."],
  ["laneProblem", "pink", [26, 29], [3.9, 5.2], "IF SOMETHING GOES WRONG", "Any step that cannot recover, or a night with nothing worth building, lands here: a status email saying what happened, so every night ends with an email."],
];
const LANES = LANES_WIDE.map(([id, color, [c0, c1], rows, title, body]) => [id, color, [col(c0), col(c1 + 0.5) - 1], rows, title, body]);
for (const p of Object.values(PLACE)) p[0] = col(p[0]);
// An agent step is drawn three times as wide as the others, and a lane starts a little further right.
const X = [0];
for (let c = 0; c < COLS.length - 1; c++) {
  const agent = AGENTS.some((id) => PLACE[id][0] === c);
  const laneStart = LANES.some(([, , [c0]]) => c0 === c + 1);
  X.push(X[c] + COL + (agent ? 192 : 0) + (laneStart ? 48 : 0));
}

if (STEP === "layout") {
  const L = flow.layout.nodes;
  for (const [id, [c, r]] of Object.entries(PLACE)) {
    if (!L[id]) throw new Error("no layout for " + id);
    L[id].position = { x: X[c], y: Y0 + r * ROW };
  }
  for (const id of AGENTS) L[id].size = { width: 288, height: 96 };
  for (const [tool, agent] of Object.entries(TOOLS)) L[tool].position = { x: L[agent].position.x + 96, y: 216 };
  flow.nodes = flow.nodes.filter((n) => n.type !== "stickyNote");
  for (const [id, color, [c0, c1], [r0, r1], title, body] of LANES) {
    flow.nodes.push({ id, type: "stickyNote", typeVersion: "1.0", display: { label: title }, inputs: { color, content: `**${title}**\n\n${body}` } });
    L[id] = { position: { x: X[c0] - 56, y: Y0 + r0 * ROW - 120 }, size: { width: X[c1] - X[c0] + 96 + 112, height: (r1 - r0) * ROW + 96 + 150 }, collapsed: false };
  }
  // notes first so they draw behind the steps
  flow.nodes.sort((a, b) => (b.type === "stickyNote") - (a.type === "stickyNote"));
  save();
  console.log("laid out", Object.keys(PLACE).length, "steps in", LANES.length, "lanes");
  process.exit(0);
}

/* ---- build ------------------------------------------------------------- */
const CORE = ["core.trigger.scheduled", "core.logic.decision", "core.action.script", "core.control.end", "core.logic.delay", "core.subflow", "core.trigger.manual"];
const defs = [...CORE, ...new Set(Object.values(T))].map(reg);
const ver = Object.fromEntries(defs.map((d) => [d.nodeType, d.version]));

// The night's pick, from Pick the lead (the public flow has no backup scout).
// A step's error counts only once its retry gave up (the hiccup steps record it).
const PICK = `var R = ($vars.pickLead && $vars.pickLead.output && $vars.pickLead.output.idea) || {};
var M = ($vars.recallIdeas && $vars.recallIdeas.output) || null;
var RC = ($vars.checkRepeat && $vars.checkRepeat.output) || null;
function realErr(e) { return e && (e.message || e.code || e.detail) ? e : null; }
function out(id) { return ($vars[id] && $vars[id].output) || null; }
function errOf(id) { return realErr($vars[id] && $vars[id].error); }
function gaveUp(id) { var h = out(id); return h && h.giveUp ? (realErr(h.error) || { message: "failed twice" }) : null; }`;
// BPMN camelCase names for the scout's snake_case fields.
const CAMEL = `var vars = {
  selected: R.selected, verdict: R.verdict, score: R.score, toolName: R.tool_name, oneLiner: R.one_liner,
  problem: R.problem, targetCustomer: R.target_customer, whyNow: R.why_now, comparables: R.comparables,
  marketNote: R.market_note, risks: R.risks, reasoning: R.reasoning, inspirationUrls: R.inspiration_urls,
  postUrl: R.post_url, postText: R.post_text, spec: R.spec, riskiestAssumptions: R.riskiest_assumptions,
  firstCustomers: R.first_customers, validationTest: R.validation_test, sources: R.sources,
  candidatesConsidered: R.candidates_considered, researchNotes: R.research_notes, shortName: R.short_name,
  category: R.category, tags: R.tags, painType: R.pain_type, scores: R.scores, track: R.track,
  effort: R.effort, buildPlan: R.build_plan, launchPost: R.launch_post, couldGrow: R.could_grow,
  runnerUp: R.runner_up,
  url: (out("publish") || {}).url, catalogMode: (out("publish") || {}).catalog, runnerUpId: (out("publish") || {}).runner_up_id,
  runnerUpUrl: (out("publish") || {}).runner_up_url, summary: (out("buildTool") || {}).summary,
  pastNames: M ? M.past_names : "", recallWarning: M ? M.warning : "", errorRecall: errOf("recallIdeas"),
  libraryUrl: (out("checkSetup") || {}).library_url || "",
  signalsWarning: (out("readSignals") || {}).warning || (out("noSignals") || {}).warning || "",
  Var_RepeatCheck: RC, Var_Validation: out("validate"), Var_RunnerValidation: null,
  error: gaveUp("ventureHiccup") || errOf("ideate") || errOf("research1") || errOf("judgeDraft") || errOf("research2"), errorFallback: null, error2: gaveUp("buildHiccup"),
  error4: errOf("readBookmarks"), error3: errOf("publish")
};`;
const wrap = (body) => `${PICK}\n${CAMEL}\nvar result = (function () {\n${body}\n})();\nreturn result;`;
// Retry once (BPMN: maxRetryCount 1, 30 s backoff). `scope` restarts the count, e.g. per build attempt.
const hiccup = (self, step, scope = "0") => `var scope = ${scope};
var prev = $vars.${self} && $vars.${self}.output;
var tries = (prev && prev.scope === scope ? prev.tries : 0) + 1;
return { tries: tries, giveUp: tries >= 2, scope: scope, error: $vars.${step}.error };`;
const ATTEMPT = "($vars.validate && $vars.validate.output && $vars.validate.output.attempt) || 0";

/* Pick the lead: merge the two scouts' answers into the shape the rest of the
   flow (and the BPMN scripts) expect: the higher score in the top-level fields
   (the project on a tie), the other in runner_up when it reaches 6. */
const RUNNER_KEYS = ["track", "short_name", "tool_name", "one_liner", "problem", "target_customer", "why_now", "comparables", "market_note", "risks", "riskiest_assumptions", "first_customers", "validation_test", "build_plan", "launch_post", "could_grow", "effort", "verdict", "score", "scores", "category", "tags", "pain_type", "sources", "inspiration_urls", "reasoning", "spec"];
const pickLead = `function got(id) { var o = $vars[id] && $vars[id].output; return o && typeof o === "object" && (o.selected !== undefined || o.short_name) ? o : null; }
var V = got("ventureScout"), P = got("projectScout");
if (V) V.track = "venture";
if (P) P.track = "build";
function ok(x) { return !!x && x.selected === true && typeof x.score === "number" && x.score >= 6; }
function label(x) { return x.track === "build" ? "Project" : "Venture"; }
function notes(x, name) {
  if (!x) return name + ": the scout did not finish tonight.";
  var s = x.sharpen_notes ? "\\nSharpening" + (typeof x.first_score === "number" ? " (" + x.first_score + " to " + x.score + ")" : "") + ": " + x.sharpen_notes : "";
  return name + ": " + (x.research_notes || "") + s;
}
var picks = [V, P].filter(ok).sort(function (a, b) { return (b.score - a.score) || (a.track === "build" ? -1 : 1); });
var lead = picks[0] || null, other = picks[1] || null;
var idea = JSON.parse("{}");
if (lead) { for (var k in lead) idea[k] = lead[k]; }
else { idea.selected = false; idea.verdict = "pass"; idea.score = Math.max((V && V.score) || 0, (P && P.score) || 0); }
var ru = JSON.parse("{}");
if (other) ${JSON.stringify(RUNNER_KEYS)}.forEach(function (k) { if (other[k] !== undefined) ru[k] = other[k]; });
idea.runner_up = ru;
// one track in the public flow: report the project scout only when it ran
idea.candidates_considered = P ? "VENTURE\\n" + ((V && V.candidates_considered) || "(the venture scout did not finish)") + "\\n\\nPROJECT\\n" + (P.candidates_considered || "") : ((V && V.candidates_considered) || "");
idea.research_notes = P ? notes(V, "Venture") + "\\n\\n" + notes(P, "Project") : notes(V, "Venture");
var why = [];
if (lead) why.push(lead.reasoning || "");
if (other) why.push("Runner-up (" + label(other) + ", " + other.score + "): " + (other.reasoning || ""));
[[V, "Venture"]].concat(P ? [[P, "Project"]] : []).forEach(function (p) {
  if (!ok(p[0])) why.push(p[1] + " fell short tonight" + (p[0] ? " (" + p[0].score + "): " + (p[0].reasoning || "") : ": the scout did not finish."));
});
idea.reasoning = why.join("\\n\\n");
return { ok: !!(V || P), idea: idea };`;

const scripts = {
  loadSamples: src("Task_LoadSamples").replace(/return samples;\s*$/, "return { candidates: samples };"),
  // the function's own message (in detail) says what is missing; the job fails with it
  setupFailed: `var e = Object.assign({ message: "", detail: "" }, ($vars.checkSetup && $vars.checkSetup.error) || {});\nvar d = typeof e.detail === "string" ? e.detail : e.detail ? JSON.stringify(e.detail) : "";\nthrow new Error(d || e.message || "Setup is incomplete: see docs/SETUP.md");`,
  // An inline agent's inputs must be plain references, so these two gather the ones that need a fallback.
  scoutInputs: `return {
  candidates: $vars.loadSamples?.output?.candidates ?? $vars.readBookmarks?.output?.candidates ?? [],
  past_ideas: $vars.recallIdeas?.output?.past_ideas ?? [],
  profile: $vars.recallIdeas?.output?.profile ?? '',
  taste: $vars.recallIdeas?.output?.taste ?? '',
  investor_signals: $vars.readSignals?.output?.digest ?? ''
};`,
  buildInputs: `return {
  post_text: $vars.checkRepeat?.output?.idea?.post_text ?? '',
  previous_error: ($vars.validate?.output ?? {})['error'] ?? ''
};`,
  noSignals: `var e = $vars.readSignals && $vars.readSignals.error;\nreturn { warning: "Reading investor signals failed, so the scouts worked from the bookmarks alone tonight: " + ((e && (e.detail || e.message)) || "unknown error") };`,
  noMemory: `var e = $vars.recallIdeas && $vars.recallIdeas.error;\nreturn { warning: "Recalling past ideas failed, so the scout has no memory tonight: " + ((e && (e.detail || e.message)) || "unknown error") };`,
  ventureHiccup: hiccup("ventureHiccup", "ventureScout"),
  projectHiccup: hiccup("projectHiccup", "projectScout"),
  pickLead,
  // a join step: the converter's auto-layout breaks when the retry's "skip" edge lands straight on ProjectScout
  ventureDone: "return { venture: !!($vars.ventureScout && $vars.ventureScout.output) };",
  backupHiccup: hiccup("backupHiccup", "rankFallback"),
  buildHiccup: hiccup("buildHiccup", "buildTool", ATTEMPT),
  runnerHiccup: hiccup("runnerHiccup", "buildRunner"),
  checkRepeat: `${PICK}\n${CAMEL}\nvar rc = (function () {\n${src("Task_CheckRepeat")}\n})();\nreturn { proceed: rc.proceed, isRepeat: rc.isRepeat, repeatOf: rc.repeatOf, hasRunner: rc.hasRunner, idea: JSON.parse(JSON.stringify(R)) };`,
  // A model sometimes writes the rest of its tool call after the page ("</parameter><parameter name=..."):
  // keep the document up to its last </html>, check that, and publish what was checked.
  validate: `var raw = ($vars.buildTool && $vars.buildTool.output && $vars.buildTool.output.html) || "";\nvar end = raw.toLowerCase().lastIndexOf("</html>");\nvar vars = { html: end >= 0 ? raw.slice(0, end + 7) : raw, Var_Validation: ($vars.validate && $vars.validate.output) || null };\nvar result = (function () {\n${src("Task_Validate")}\n})();\nreturn { isValid: result.isValid, error: result.error, attempt: result.attempt, html: vars.html };`,
  validateRunner: `var vars = { runnerHtml: ($vars.buildRunner && $vars.buildRunner.output && $vars.buildRunner.output.html) || "" };\nvar result = (function () {\n${src("Task_ValidateRunner")}\n})();\nreturn result;`,
  composeBrief: wrap(src("Task_ComposeBrief").replace(/(var memory = [^\n]*\n)/, '$1var signalsNote = ["Investor signals", vars.signalsWarning];\n').split(", memory, backup").join(", memory, signalsNote, backup").replace("IdeaRanker failed tonight, so the backup scout (same prompt and tools, GPT-5.5)", "Both specialist scouts failed tonight, so the backup scout (one agent for both tracks, GPT-5.5)").replace("IdeaRanker's error", "The venture scout's error")),
  composeStatus: wrap(src("Task_ComposeStatus").replace("lines = lines.filter(", 'if (vars.signalsWarning) lines.push(["Investor signals", vars.signalsWarning]);\nlines = lines.filter(')),
};
for (const s of Object.values(scripts)) new Function("$vars", s); // syntax check

const js = (expression, fieldType) => ({ type: "jsExpression", expression, fieldType });
const IDEA = "$vars.checkRepeat.output.idea";
const errOut = { error: { type: "object", description: "Error information if the step fails", source: "=Error", var: "error" } };
const scriptOut = { output: { type: "object", description: "The return value of the script", source: "=result.response", var: "output" }, ...errOut };
const node = (id, type, label, inputs = {}, outputs) => ({ id, type, typeVersion: ver[type], display: { label }, inputs, ...(outputs ? { outputs } : {}) });
const script = (id, label) => node(id, "core.action.script", label, { script: scripts[id] }, scriptOut);
const decision = (id, label, expression, trueLabel, falseLabel) => node(id, "core.logic.decision", label, { expression, trueLabel, falseLabel });
const wait = (id) => node(id, "core.logic.delay", "Wait 30 s", { timerType: "timeDuration", timerPreset: "custom", timerValue: "PT30S" });
const caught = (inputs) => ({ ...inputs, errorHandlingEnabled: true });
const ideaField = ["track", "effort", "build_plan", "launch_post", "could_grow", "short_name", "verdict", "score", "scores", "category", "tags", "pain_type", "one_liner", "problem", "target_customer", "why_now", "comparables", "market_note", "risks", "riskiest_assumptions", "first_customers", "validation_test", "reasoning", "candidates_considered", "research_notes", "sources", "inspiration_urls", "post_url"];

let nodes = [
  // 1 · Gather
  node("nightly", "core.trigger.scheduled", "On schedule", { entryPointId: "7b1f3c2e-5a4d-4e8b-9c61-2f0d8a6e4b13", timerType: "timeCycle", timerValue: "R/2026-10-27T20:30:00Z/P1D" },
    { output: { type: "object", description: "The return value of the trigger.", source: "=result.response", var: "output" } }),
  node("checkSetup", "core.subflow", "Check the setup", { errorHandlingEnabled: true }, errOut),
  script("setupFailed", "Stop: setup incomplete"),
  node("endSetup", "core.control.end", "Not reached", {}, { outcome: { source: "=js:'setup incomplete'" } }),
  decision("sampleMode", "Sample mode?", "$vars.nightly.output.useSamples === true", "Samples", "Live"),
  script("loadSamples", "Load sample bookmarks"),
  node("readBookmarks", "core.subflow", "Read my X bookmarks", { errorHandlingEnabled: true }, errOut),
  node("recallIdeas", "core.subflow", "Recall past ideas", { errorHandlingEnabled: true }, errOut),
  script("noMemory", "Carry on without memory"),
  node("readSignals", "core.subflow", "Read investor signals", { errorHandlingEnabled: true }, errOut),
  script("noSignals", "Carry on without signals"),
  // 2 · Scout
  // The agents themselves are carried over below. ventureScout is the final judgement.
  script("scoutInputs", "Gather scout inputs"),
  script("ventureHiccup", "Final judgement failed"),
  decision("ventureTryAgain", "First failure?", "$vars.ventureHiccup.output.tries < 2", "Try again", "Skip it"),
  wait("ventureWait"),
  script("projectHiccup", "ProjectScout failed"),
  decision("projectTryAgain", "First failure?", "$vars.projectHiccup.output.tries < 2", "Try again", "Skip it"),
  wait("projectWait"),
  script("pickLead", "Pick the lead"),
  decision("anyPick", "Did the scout answer?", "$vars.pickLead.output.ok === true", "Yes", "No"),
  script("backupHiccup", "Backup scout failed"),
  decision("backupTryAgain", "First failure?", "$vars.backupHiccup.output.tries < 2", "Try again", "Give up"),
  wait("backupWait"),
  script("checkRepeat", "Already in the library?"),
  decision("winner", "Worth building?", "$vars.checkRepeat.output.proceed === true", "Yes", "No"),
  // 3 · Build
  script("buildInputs", "Gather build inputs"),
  script("buildHiccup", "ToolBuilder failed"),
  decision("buildTryAgain", "First failure?", "$vars.buildHiccup.output.tries < 2", "Try again", "Give up"),
  wait("buildWait"),
  script("validate", "Check the prototype"),
  decision("valid", "Prototype OK?", "$vars.validate.output.isValid === true", "OK", "Not OK"),
  decision("retry", "Rebuild it?", "$vars.validate.output.attempt < 2", "Rebuild", "Give up"),
  decision("runner", "Runner-up to build?", "$vars.checkRepeat.output.hasRunner === true", "Yes", "No"),
  script("runnerHiccup", "Runner-up build failed"),
  decision("runnerTryAgain", "First failure?", "$vars.runnerHiccup.output.tries < 2", "Try again", "Skip it"),
  wait("runnerWait"),
  script("validateRunner", "Check the runner-up prototype"),
  // 4 · Publish & email
  node("publish", T.publish, "Publish to GitHub Pages", caught({
    html: js("$vars.validate.output.html ?? $vars.buildTool.output.html", "string"),
    tool_name: js(`${IDEA}.tool_name`, "string"),
    idea: js(`((I) => ({ ${ideaField.map((f) => `${f}: I.${f}`).join(", ")}, summary: $vars.buildTool.output.summary }))(${IDEA})`, "object"),
    runner_up: js(`${IDEA}.runner_up ?? {}`, "object"),
    runner_html: js("''", "string"),
    runner_summary: js("''", "string"),
    run_mode: js("$vars.nightly.output.useSamples === true ? 'sample' : 'live'", "string"),
    assets_folder: js("''", "string") }), errOut),
  script("composeBrief", "Write the founder brief"),
  node("endDone", "core.control.end", "Done: brief sent", {}, { outcome: { source: "=js:'published: ' + $vars.publish.output.url" } }),
  // If something goes wrong
  script("composeStatus", "Write the status email"),
  node("endStatus", "core.control.end", "Done: status sent", {}, { outcome: { source: "=js:$vars.composeStatus.output.kind" } }),
  // Listed last on purpose: the converter's auto-layout fails ("reading 'get'") when this join comes earlier in the list.
  script("ventureDone", "Venture scout done"),
];

let E = [
  ["nightly", "output", "checkSetup"],
  ["checkSetup", "output", "sampleMode"], ["checkSetup", "error", "setupFailed"], ["setupFailed", "success", "endSetup"],
  ["sampleMode", "true", "loadSamples"], ["sampleMode", "false", "readBookmarks"],
  ["loadSamples", "success", "recallIdeas"], ["readBookmarks", "output", "recallIdeas"], ["readBookmarks", "error", "composeStatus"],
  ["recallIdeas", "output", "readSignals"], ["recallIdeas", "error", "noMemory"], ["noMemory", "success", "readSignals"],
  ["readSignals", "output", "scoutInputs"], ["readSignals", "error", "noSignals"], ["noSignals", "success", "scoutInputs"],
  ["scoutInputs", "success", "ideate"],
  ["ideate", "success", "research1"], ["ideate", "error", "composeStatus"],
  ["research1", "success", "judgeDraft"], ["research1", "error", "composeStatus"],
  ["judgeDraft", "success", "research2"], ["judgeDraft", "error", "composeStatus"],
  ["research2", "success", "ventureScout"], ["research2", "error", "composeStatus"],
  ["ventureScout", "success", "ventureDone"], ["ventureScout", "error", "ventureHiccup"],
  ["ventureHiccup", "success", "ventureTryAgain"], ["ventureTryAgain", "true", "ventureWait"], ["ventureWait", "output", "ventureScout"], ["ventureTryAgain", "false", "ventureDone"], ["ventureDone", "success", "projectScout"],
  ["projectScout", "output", "pickLead"], ["projectScout", "error", "projectHiccup"],
  ["projectHiccup", "success", "projectTryAgain"], ["projectTryAgain", "true", "projectWait"], ["projectWait", "output", "projectScout"], ["projectTryAgain", "false", "pickLead"],
  ["pickLead", "success", "anyPick"], ["anyPick", "true", "checkRepeat"], ["anyPick", "false", "rankFallback"],
  ["rankFallback", "output", "checkRepeat"], ["rankFallback", "error", "backupHiccup"],
  ["backupHiccup", "success", "backupTryAgain"], ["backupTryAgain", "true", "backupWait"], ["backupWait", "output", "rankFallback"], ["backupTryAgain", "false", "composeStatus"],
  ["checkRepeat", "success", "winner"],
  ["winner", "true", "buildInputs"], ["buildInputs", "success", "buildTool"], ["winner", "false", "composeStatus"],
  ["buildTool", "success", "validate"], ["buildTool", "error", "buildHiccup"],
  ["buildHiccup", "success", "buildTryAgain"], ["buildTryAgain", "true", "buildWait"], ["buildWait", "output", "buildInputs"], ["buildTryAgain", "false", "composeStatus"],
  ["validate", "success", "valid"],
  ["valid", "true", "runner"], ["valid", "false", "retry"],
  ["retry", "true", "buildInputs"], ["retry", "false", "composeStatus"],
  ["runner", "true", "buildRunner"], ["runner", "false", "publish"],
  ["buildRunner", "output", "validateRunner"], ["buildRunner", "error", "runnerHiccup"],
  ["runnerHiccup", "success", "runnerTryAgain"], ["runnerTryAgain", "true", "runnerWait"], ["runnerWait", "output", "buildRunner"], ["runnerTryAgain", "false", "publish"],
  ["validateRunner", "success", "publish"],
  ["publish", "output", "composeBrief"], ["publish", "error", "composeStatus"],
  ["composeBrief", "success", EMAIL.brief], [EMAIL.brief, "output", "endDone"],
  ["composeStatus", "success", EMAIL.status], [EMAIL.status, "output", "endStatus"],
];
nodes = nodes.filter((n) => !DROP.has(n.id));
// close the gaps the dropped steps leave
E = E.filter(([s, , t]) => !DROP.has(s) && !DROP.has(t)).concat([["ventureDone", "success", "pickLead"], ["anyPick", "false", "composeStatus"], ["valid", "true", "publish"]], Object.entries(TOOLS).map(([tool, agent]) => [agent, "tool", tool]));
const edges = E.map(([s, p, t]) => ({ id: `e-${s}-${p}-${t}`, sourceNodeId: s, sourcePort: p, targetNodeId: t, targetPort: "input" }));

const bindings = [];
for (const t of new Set(Object.values(T))) {
  const b = reg(t).model.bindings;
  const short = b.resourceKey;
  for (const v of b.values)
    // An in-solution step has an empty folder. Leave the default out rather than "": an empty
    // string makes Orchestrator refuse to start the job, while no default means the flow's own folder.
    bindings.push({ id: `b${short}${v.name === "name" ? "Name" : "Folder"}`, name: v.name, type: "string", resource: b.resource, resourceKey: b.resourceKey, ...(v.default ? { default: v.default } : {}), propertyAttribute: v.propertyAttribute, resourceSubType: b.resourceSubType });
}

// carry the CLI-owned Gmail nodes over verbatim
const isConn = (t) => t.startsWith("uipath.connector.");
const keptNodes = flow.nodes.filter((n) => isConn(n.type));
if (keptNodes.length !== 2) throw new Error("expected the two Gmail nodes, found " + keptNodes.length);
// the brief goes to the address in the Granted_Email_To asset
for (const n of keptNodes) {
  const p = n.inputs.detail.bodyParameters; // the editor writes the same reference in brackets
  if (p.To !== "=js:($vars.checkSetup.output.email_to)") p.To = "=js:$vars.checkSetup.output.email_to";
}
// and the inline agents with their tools
const isAgent = (t) => t.startsWith("uipath.agent.");
const agentNodes = flow.nodes.filter((n) => isAgent(n.type));
for (const id of [...AGENTS, ...Object.keys(TOOLS)]) if (!agentNodes.some((n) => n.id === id)) throw new Error("the flow file has lost its inline agent step " + id);
// `uip agent refresh` drops this switch, and without it a failed agent stops the run before the status email
for (const n of agentNodes) if (AGENTS.includes(n.id)) n.inputs.errorHandlingEnabled = true;
const all = [...nodes, ...agentNodes, ...keptNodes];
for (const [s, , t] of E) for (const id of [s, t]) if (!all.some((n) => n.id === id)) throw new Error("edge to unknown node " + id);
for (const id of Object.keys(PLACE)) if (!all.some((n) => n.id === id)) throw new Error("placed unknown node " + id);
for (const n of all) if (!PLACE[n.id] && !TOOLS[n.id]) throw new Error("no place for " + n.id);

/* XBookmarks, RecallIdeas and InvestorSignals reject unknown inputs, and the converter copies a
   step's errorHandlingEnabled switch into the job's arguments. So each runs
   inside a subflow with no switch of its own; the subflow catches its failure. */
const wrapCall = (id, type, label, inputs, outs) => {
  const start = id + "Start", call = id + "Call", end = id + "End";
  return {
    nodes: [
      node(start, "core.trigger.manual", "Start", { entryPointId: { readBookmarks: "3c9e1d52-7f4a-4b6e-8a21-5d0c9b7e2f61", recallIdeas: "8a4d2f1b-6c3e-4d7a-9b05-1e8f7c6a3d29", readSignals: "5e2c7a91-3b4d-4f86-a1c9-7d0e2b8f4a63", checkSetup: "c4a1e8d2-9f3b-4e7c-a5d6-2b8f0e1c7a94" }[id], isDefaultEntryPoint: true },
        { output: { type: "object", description: "Data passed when manually triggering the workflow.", source: "null", var: "output" } }),
      node(call, type, label, inputs, errOut),
      node(end, "core.control.end", "End", {}, Object.fromEntries(outs.map(([k]) => [k, { source: "=js:$vars." + call + ".output." + k }]))),
    ],
    edges: [
      { id: "e-" + start + "-" + call, sourceNodeId: start, sourcePort: "output", targetNodeId: call, targetPort: "input" },
      { id: "e-" + call + "-" + end, sourceNodeId: call, sourcePort: "output", targetNodeId: end, targetPort: "input" },
    ],
    variables: { globals: outs.map(([k, type]) => ({ id: k, direction: "out", type })), nodes: [] },
    layout: { nodes: { [start]: { position: { x: 0, y: 0 } }, [call]: { position: { x: 176, y: 0 } }, [end]: { position: { x: 352, y: 0 } } } },
  };
};
const oldSubflows = flow.subflows || {};
flow.subflows = {
  checkSetup: wrapCall("checkSetup", T.setup, "CheckSetup", { check_x: js("false", "boolean") }, [["email_to", "string"], ["library_url", "string"], ["catalog_mode", "string"]]),
  readBookmarks: wrapCall("readBookmarks", T.bookmarks, "XBookmarks", { max_results: js("10", "number"), assets_folder: js("''", "string") }, [["candidates", "array"], ["count", "number"]]),
  recallIdeas: wrapCall("recallIdeas", T.recall, "RecallIdeas", { limit: js("100", "number"), assets_folder: js("''", "string") },
    [["past_ideas", "array"], ["past_names", "string"], ["count", "number"], ["warning", "string"], ["profile", "string"], ["taste", "string"]]),
  readSignals: wrapCall("readSignals", T.signals, "InvestorSignals", { max_age_days: js("60", "number") }, [["digest", "string"], ["count", "number"], ["warning", "string"]]),
};

/* The VS Code editor adds icons, ids and output types to a step, and moves some steps to a newer
   version. Keep those when the step is still the same type: without the output types the editor
   shows a warning on each step that reads another's result. A function's output type comes from
   its own schema, so it follows the function. */
const before = Object.fromEntries([...flow.nodes, ...Object.values(oldSubflows).flatMap((s) => s.nodes)].map((n) => [n.id, n]));
const defOf = Object.fromEntries(defs.map((d) => [d.nodeType, d]));
const oldDef = (type, version) => flow.definitions.find((d) => d.nodeType === type && d.version === version);
for (const n of [...nodes, ...Object.values(flow.subflows).flatMap((s) => s.nodes)]) {
  const old = before[n.id];
  if (old && old.type === n.type) {
    if (old.typeVersion !== n.typeVersion && oldDef(n.type, old.typeVersion)) {
      n.typeVersion = old.typeVersion;
      defOf[n.type] = oldDef(n.type, old.typeVersion);
    }
    for (const k of ["model", "uniqueId"]) if (old[k] !== undefined) n[k] = old[k];
    n.display = { ...old.display, ...n.display };
    for (const [k, o] of Object.entries(old.outputs || {})) if (k !== "output" || n.type === "core.action.script") n.outputs = { ...n.outputs, [k]: { ...o, ...(n.outputs || {})[k] } };
  }
  const out = n.type.startsWith("uipath.core.function.") && defOf[n.type].outputDefinition && defOf[n.type].outputDefinition.output;
  if (out) n.outputs = { output: out, ...n.outputs };
}

Object.assign(flow, {
  nodes: all,
  edges,
  definitions: [...defs.map((d) => defOf[d.nodeType]), ...flow.definitions.filter((d) => isConn(d.nodeType) || isAgent(d.nodeType))],
  bindings: [...bindings, ...flow.bindings.filter((b) => /^connection$/i.test(b.resource))],
  variables: {
    globals: [
      { id: "useSamples", direction: "in", type: "boolean", defaultValue: false, description: "Use the built-in sample bookmarks instead of reading X (test runs)", triggerNodeId: "nightly" },
      { id: "outcome", direction: "out", type: "string", description: "published: <url>, or the status kind (failed, build_failed, repeat, pass)" },
    ],
    nodes: (flow.variables && flow.variables.nodes) || [],
    variableUpdates: {},
  },
  layout: { nodes: Object.fromEntries(all.map((n) => [n.id, (flow.layout.nodes || {})[n.id] || { position: { x: 0, y: 0 } }])),
    edges: Object.fromEntries(Object.entries(flow.layout.edges || {}).filter(([id]) => edges.some((e) => e.id === id))) },
});
save();
console.log(`built ${all.length} steps, ${edges.length} edges, ${flow.bindings.length} bindings, ${flow.definitions.length} definitions`);
