
function esc(v) { return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function para(v) { return esc(v).replace(/\n/g, "<br>"); }
function msg(e) { if (!e) return ""; return [e.message, e.detail].filter(function (x) { return x; }).join(" — ") || JSON.stringify(e); }
var failures = [
  ["Read my X bookmarks", vars.error4], ["Find the venture (VentureScout)", vars.error],
  ["Build prototype (ToolBuilder)", vars.error2], ["Publish to GitHub Pages", vars.error3]
].filter(function (f) { return f[1]; });
var buildFailed = vars.Var_Validation && vars.Var_Validation.isValid === false;
var kind, subject, lines;
if (failures.length) {
  kind = "failed";
  subject = "Granted: tonight's run failed at " + failures[0][0];
  lines = [["What failed", failures.map(function (f) { return f[0] + ": " + msg(f[1]); }).join("\n")],
    ["What happens next", "Nothing was published. The next scheduled run will try again. If the same step fails again, open the run in Orchestrator, or see docs/TROUBLESHOOTING.md."]];
} else if (buildFailed) {
  kind = "build_failed";
  subject = "Granted: found an idea, but the prototype failed validation" + (vars.toolName ? " (" + vars.toolName + ")" : "");
  lines = [["The idea", vars.oneLiner], ["Why the prototype was rejected", vars.Var_Validation.error],
    ["Verdict", (vars.verdict || "") + (vars.score != null ? " · " + vars.score + "/10" : "")], ["The problem", vars.problem],
    ["Why this one", vars.reasoning], ["Research done", vars.researchNotes]];
} else if (vars.Var_RepeatCheck && vars.Var_RepeatCheck.isRepeat) {
  kind = "repeat";
  subject = "Granted: tonight's best idea is already in the library (" + vars.Var_RepeatCheck.repeatOf + ")";
  lines = [["What happened", "The scout's pick, " + vars.Var_RepeatCheck.repeatOf + ", is already in the library, so no prototype was built tonight."],
    ["The idea it picked", vars.oneLiner], ["Ideas considered", vars.candidatesConsidered],
    ["What happens next", "Tomorrow's run reads your newest bookmarks again. Bookmarking a few new posts gives the scout fresh material."]];
} else {
  kind = "pass";
  subject = "Granted: nothing worth building tonight";
  lines = [["Why", vars.reasoning], ["Ideas considered", vars.candidatesConsidered], ["Research done", vars.researchNotes]];
}
if (vars.recallWarning || vars.errorRecall) lines.push(["Library memory", vars.recallWarning || ("Recalling past ideas failed, so the scout had no memory tonight: " + msg(vars.errorRecall))]);
lines = lines.filter(function (r) { return r[1]; });
var h3 = "margin:16px 0 4px;font-size:15px";
var html = "<div style=\"font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:640px;color:#1a1a1a;line-height:1.5\">"
  + "<p style=\"margin:0 0 4px;color:#666;font-size:13px\">Granted nightly status</p>"
  + "<h1 style=\"margin:0 0 14px;font-size:20px\">" + esc(subject.replace(/^Granted: /, "")) + "</h1>"
  + lines.map(function (r) { return "<h3 style=\"" + h3 + "\">" + esc(r[0]) + "</h3><p style=\"margin:0\">" + para(r[1]) + "</p>"; }).join("")
  + "</div>";
var text = subject + "\n\n" + lines.map(function (r) { return r[0] + ":\n" + r[1]; }).join("\n\n");
return { kind: kind, subject: subject, html: html, text: text };
