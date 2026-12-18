/* Switches how GrantedFlow's function steps are keyed, in place:
     node keys.cjs <solution dir> project   by project id, the only form the VS Code editor keeps when it saves
     node keys.cjs <solution dir> name      by process name, the form a solution deploy needs (docs/DEVELOPING.md) */
const fs = require("fs");
const path = require("path");
const [SOL, MODE] = process.argv.slice(2);
if (!["project", "name"].includes(MODE)) throw new Error("say project or name");
const file = path.join(SOL, "GrantedFlow/GrantedFlow.flow");
const flow = JSON.parse(fs.readFileSync(file, "utf8"));
const bindings = [];
for (const d of flow.definitions.filter((d) => d.nodeType.startsWith("uipath.core.function."))) {
  const b = d.model.bindings;
  const name = b.values.find((v) => v.name === "name").default;
  b.resourceKey = MODE === "name" ? name : d.nodeType.split(".").pop();
  for (const v of b.values)
    // An in-solution step has an empty folder. Leave the default out rather than "": an empty
    // string makes Orchestrator refuse to start the job, while no default means the flow's own folder.
    bindings.push({ id: `b${name}${v.name === "name" ? "Name" : "Folder"}`, name: v.name, type: "string", resource: b.resource, resourceKey: b.resourceKey, ...(v.default ? { default: v.default } : {}), propertyAttribute: v.propertyAttribute, resourceSubType: b.resourceSubType });
}
// connections: one entry per connection and attribute (the editor can add duplicates)
const seen = new Set();
const rest = flow.bindings.filter((b) => b.resource !== "process").filter((b) => {
  const k = [b.resource, b.resourceKey, b.propertyAttribute].join("|");
  return !seen.has(k) && seen.add(k);
});
flow.bindings = [...bindings, ...rest];
fs.writeFileSync(file, JSON.stringify(flow, null, 2) + "\n");
