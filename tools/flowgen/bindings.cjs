/* Writes GrantedFlow's bindings_v2.json from the .flow file: one process
   binding per function the flow calls (keyed by its process name,
   which the deploy resolves to the copy in the deployment's folder), the Gmail and
   UiPath GenAI Activities connections, and the nightly trigger. Then it copies the process bindings into the flow's solution
   resource as runtimeDependencies, which `uip solution resources refresh`
   does not do for flows.

     node bindings.cjs <solution dir>                                          */
const fs = require("fs");
const path = require("path");
const [SOL] = process.argv.slice(2);
const flowDir = path.join(SOL, "GrantedFlow");
const flow = JSON.parse(fs.readFileSync(path.join(flowDir, "GrantedFlow.flow"), "utf8"));

const allNodes = [...flow.nodes, ...Object.values(flow.subflows || {}).flatMap((s) => s.nodes)];
const resources = [];
const seen = new Set();
for (const b of flow.bindings) {
  if (b.resource === "process" && b.name === "name" && !seen.has(b.resourceKey)) {
    seen.add(b.resourceKey);
    const step = allNodes.find((n) => n.display && n.display.label && n.display.label.includes(b.default));
    resources.push({
      resource: "process",
      key: b.resourceKey,
      id: `process${b.resourceKey}`,
      name: b.default,
      // an empty folder means the deployment's own folder
      value: { folderPath: { isExpression: false, displayName: "Folder path" }, name: { defaultValue: b.default, isExpression: false, displayName: "Process name" } },
      metadata: { ActivityName: step ? step.display.label : b.default, BindingsVersion: "2.2", DisplayLabel: "name", SolutionsSupport: "true", subType: b.resourceSubType },
    });
  }
}
const connection = (connector) => flow.bindings.find((b) => b.resource === "connection" && b.propertyAttribute === "ConnectionId" && b.name.startsWith(connector));
const conns = [
  { connector: "uipath-google-gmail", name: "Gmail", activity: "Email morning brief" },
  { connector: "uipath-uipath-airdk", name: "UiPath GenAI Activities", activity: "Web Summary" }, // the Researcher steps' tool
].flatMap((c) => (connection(c.connector) ? [{ ...c, key: connection(c.connector).resourceKey }] : []));
for (const c of conns) {
  resources.push(
    c.connector === "uipath-google-gmail"
      ? {
          resource: "connection",
          key: c.key,
          id: `connection${c.key}`,
          value: { ConnectionId: { defaultValue: c.key, isExpression: false, displayName: "Gmail connection" } },
          metadata: { ActivityName: c.activity, BindingsVersion: "2.2", DisplayLabel: "Gmail connection", UseConnectionService: "true", Connector: c.connector },
        }
      : // an inline agent's tool: the form `uip agent validate --inline-in-flow` checks for
        {
          resource: "connection",
          key: c.key,
          value: { connectionId: { defaultValue: c.key, isExpression: false, displayName: "Connection ID" } },
          metadata: { connector: c.connector, useConnectionService: "true", bindingsVersion: "2.2", solutionsSupport: "true" },
        },
  );
}
// the deploy script sets the real schedule (docs/SETUP.md, step 4)
resources.push({
  resource: "TimeTrigger",
  key: "nightly",
  id: "TimeTrigger_nightly",
  value: {},
  metadata: { TimeZone: null, CronExpression: "0 30 20 1/1 * ? *", ActivityName: "Time Trigger", BindingsVersion: "2.2", DisplayLabel: "FullName", SolutionsSupport: "true" },
});
fs.writeFileSync(path.join(flowDir, "bindings_v2.json"), JSON.stringify({ version: "2.0", resources: resources.map(({ name, ...x }) => x) }, null, 2) + "\n");

const resFile = path.join(SOL, "resources/solution_folder/process/flow/GrantedFlow.json");
if (fs.existsSync(resFile)) {
  const r = JSON.parse(fs.readFileSync(resFile, "utf8"));
  // the connection and trigger entries are what `resources refresh` writes on a first sync
  const others = [];
  for (const c of conns)
    others.push({
      bindingType: "connection",
      bindingKey: c.key,
      bindingValues: { connectionId: { defaultValue: c.key, isExpression: false } },
      bindingMetadata: { activityName: c.activity, bindingsVersion: "2.2", connector: c.connector, useConnectionService: "true" },
      resourceKind: "Connection",
      resourceType: c.connector,
      resourceKey: c.key,
      resourceName: c.name,
    });
  others.push({ bindingType: "TimeTrigger", bindingKey: "nightly", bindingValues: {}, bindingMetadata: { activityName: "Time Trigger", bindingsVersion: "2.2", solutionsSupport: "true" }, resourceKind: "TimeTrigger" });
  r.resource.runtimeDependencies = resources
    .filter((x) => x.resource === "process")
    .map((x) => ({
      bindingType: "process",
      bindingKey: x.key,
      bindingValues: { folderPath: { isExpression: false }, name: { defaultValue: x.name, isExpression: false } },
      bindingMetadata: { activityName: x.metadata.ActivityName, bindingsVersion: "2.2", solutionsSupport: "true" },
      resourceKind: "Process",
      resourceKey: x.key,
      resourceName: x.name,
    }))
    .concat(others);
  fs.writeFileSync(resFile, JSON.stringify(r, null, 2) + "\n");
}
console.log(`bindings: ${resources.map((x) => x.name || x.key).join(", ")}`);
