
function esc(v) { return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function para(v) { return esc(v).replace(/\n/g, "<br>"); }
function fmt(n) { return typeof n === "number" ? n.toFixed(1) : String(n || ""); }
var isBuild = vars.track === "build";
var labels = isBuild ? { dig_deeper: "Ship it", watch: "Worth a try", pass: "Pass" } : { dig_deeper: "Dig deeper", watch: "Watch", pass: "Pass" };
var verdictLabel = labels[vars.verdict] || String(vars.verdict || "");
var trackLabel = isBuild ? "Project" : "Venture";
var name = vars.toolName || "Tonight's idea";
var score = fmt(vars.score);
var subject = "Granted: " + name + " (" + trackLabel + " · " + verdictLabel + ", " + score + "/10)";
var memory = ["Library memory", vars.recallWarning || (vars.errorRecall ? "Recalling past ideas failed, so tonight's scout could not check for repeats." : "")];
var backup = ["Backup scout used", vars.error ? "IdeaRanker failed tonight, so the backup scout (same prompt and tools, GPT-5.5) picked this idea. IdeaRanker's error: " + ([vars.error.message, vars.error.detail].filter(function (x) { return x; }).join(" — ") || JSON.stringify(vars.error)) : ""];
var rows = isBuild ? [
  ["Who it's for", vars.problem], ["Audience", vars.targetCustomer], ["What just became possible", vars.whyNow],
  ["How to build it", vars.buildPlan], ["Effort", vars.effort], ["Prior art", vars.comparables], ["Risks", vars.risks],
  ["Could it grow into a venture?", vars.couldGrow === true ? "Yes. See why this one." : ""],
  ["Why this one", vars.reasoning], ["Other ideas tonight", vars.candidatesConsidered], ["Research done", vars.researchNotes], memory, backup
] : [
  ["The problem", vars.problem], ["Who pays", vars.targetCustomer], ["Why now", vars.whyNow],
  ["Comparables", vars.comparables], ["Market", vars.marketNote], ["Risks", vars.risks], ["Effort", vars.effort],
  ["Riskiest assumptions", vars.riskiestAssumptions], ["First 10 customers", vars.firstCustomers], ["Test it this week", vars.validationTest],
  ["Narrowest first version", vars.buildPlan],
  ["Why this one", vars.reasoning], ["Other ideas tonight", vars.candidatesConsidered], ["Research done", vars.researchNotes], memory, backup
];
rows = rows.filter(function (r) { return r[1]; });
var ru = vars.runnerUp && vars.runnerUp.short_name && vars.runnerUpId ? vars.runnerUp : null;
var ruBuild = ru && ru.track === "build";
var ruLabels = ruBuild ? { dig_deeper: "Ship it", watch: "Worth a try", pass: "Pass" } : { dig_deeper: "Dig deeper", watch: "Watch", pass: "Pass" };
var ruRows = ru ? (ruBuild
  ? [["Who it's for", ru.problem], ["What just became possible", ru.why_now], ["How to build it", ru.build_plan], ["Effort", ru.effort], ["Launch post", ru.launch_post]]
  : [["The problem", ru.problem], ["Who pays", ru.target_customer], ["Why now", ru.why_now], ["Effort", ru.effort], ["Test it this week", ru.validation_test]]
).filter(function (r) { return r[1]; }) : [];
var ruUrl = ru ? String(vars.runnerUpUrl || "") : "";
var ruBuildFailed = ru && !ruUrl && vars.Var_RepeatCheck && vars.Var_RepeatCheck.hasRunner === true;
var library = vars.catalogMode === "live" ? (vars.libraryUrl || "") : "";
var inspiration = vars.inspirationUrls && vars.inspirationUrls.length ? vars.inspirationUrls : (vars.postUrl ? [vars.postUrl] : []);
var h3 = "margin:16px 0 4px;font-size:15px";
var sources = vars.sources && vars.sources.length ? vars.sources : [];
var block = function (r) { return "<h3 style=\"" + h3 + "\">" + esc(r[0]) + "</h3><p style=\"margin:0\">" + para(r[1]) + "</p>"; };
var links = function (title, list) { return list.length ? "<h3 style=\"" + h3 + "\">" + title + "</h3><ul style=\"margin:0;padding-left:18px\">" + list.map(function (u) { return "<li><a href=\"" + esc(u) + "\">" + esc(u) + "</a></li>"; }).join("") + "</ul>" : ""; };
var html = "<div style=\"font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:640px;color:#1a1a1a;line-height:1.5\">"
  + "<p style=\"margin:0 0 4px;color:#666;font-size:13px\">Granted morning brief · " + esc(trackLabel) + "</p>"
  + "<h1 style=\"margin:0 0 6px;font-size:22px\">" + esc(name) + "</h1>"
  + "<p style=\"margin:0 0 14px;font-size:16px\">" + para(vars.oneLiner) + "</p>"
  + "<p style=\"margin:0 0 18px\"><b>Verdict:</b> " + esc(verdictLabel) + " &middot; <b>Score:</b> " + esc(score) + "/10" + (vars.effort ? " &middot; <b>Effort:</b> " + esc(vars.effort) : "") + "</p>"
  + (vars.url ? "<p style=\"margin:0 0 22px\"><a href=\"" + esc(vars.url) + "\" style=\"background:#111;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block\">Open the prototype</a></p>" : "")
  + (vars.summary ? "<p style=\"margin:0 0 18px;color:#444\"><i>" + para(vars.summary) + "</i></p>" : "")
  + (isBuild && vars.launchPost ? "<div style=\"margin:0 0 18px;padding:12px 14px;border:1px solid #ddd;border-radius:8px;background:#fafafa\"><p style=\"margin:0 0 4px;color:#666;font-size:12px\">Draft launch post</p><p style=\"margin:0\">" + para(vars.launchPost) + "</p></div>" : "")
  + rows.map(block).join("")
  + links("Inspired by", inspiration) + links("Sources", sources)
  + (ru ? "<hr style=\"margin:26px 0 8px;border:0;border-top:1px solid #ddd\"><p style=\"margin:0 0 4px;color:#666;font-size:13px\">Tonight's other idea · " + (ruBuild ? "Project" : "Venture") + (ruUrl ? "" : " · brief only") + "</p>"
    + "<h2 style=\"margin:0 0 6px;font-size:19px\">" + esc(ru.tool_name || ru.short_name) + "</h2>"
    + "<p style=\"margin:0 0 8px\">" + para(ru.one_liner) + "</p>"
    + "<p style=\"margin:0 0 6px\"><b>Verdict:</b> " + esc(ruLabels[ru.verdict] || ru.verdict || "") + " &middot; <b>Score:</b> " + esc(fmt(ru.score)) + "/10</p>"
    + (ruUrl ? "<p style=\"margin:6px 0 4px\"><a href=\"" + esc(ruUrl) + "\" style=\"background:#111;color:#fff;padding:9px 14px;border-radius:6px;text-decoration:none;display:inline-block\">Open its prototype</a></p>" : "")
    + (ruBuildFailed ? "<p style=\"margin:6px 0;color:#666\"><i>Its prototype failed to build tonight, so it is filed as a brief only.</i></p>" : "")
    + ruRows.map(block).join("") : "")
  + (library ? "<p style=\"margin:24px 0 0;color:#666;font-size:13px\">Both are filed in the <a href=\"" + library + "\">idea library</a>.</p>" : "")
  + "</div>";
var text = subject + "\n\n" + (vars.oneLiner || "") + "\n\nPrototype: " + (vars.url || "(not published)") + "\n\n"
  + (isBuild && vars.launchPost ? "Draft launch post:\n" + vars.launchPost + "\n\n" : "")
  + rows.map(function (r) { return r[0] + ":\n" + r[1]; }).join("\n\n")
  + (inspiration.length ? "\n\nInspired by:\n" + inspiration.join("\n") : "")
  + (sources.length ? "\n\nSources:\n" + sources.join("\n") : "")
  + (ru ? "\n\n---\nTonight's other idea (" + (ruBuild ? "Project" : "Venture") + (ruUrl ? "" : ", brief only") + "): " + (ru.tool_name || ru.short_name) + "\n" + (ru.one_liner || "") + (ruUrl ? "\nPrototype: " + ruUrl : "") + (ruBuildFailed ? "\n(Its prototype failed to build tonight.)" : "") + "\n\n" + ruRows.map(function (r) { return r[0] + ":\n" + r[1]; }).join("\n\n") : "")
  + (library ? "\n\nIdea library: " + library : "");
return { subject: subject, html: html, text: text };
