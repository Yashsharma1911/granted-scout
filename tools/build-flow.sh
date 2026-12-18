#!/usr/bin/env bash
# Rebuilds GrantedScout/GrantedFlow/GrantedFlow.flow from tools/flowgen.
# Run it after changing a step script, the generator, or a function's inputs.
# Needs only the uip CLI and Node; no login (the flow's own functions are read with --local).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GEN="$ROOT/tools/flowgen"
FLOW_DIR="$ROOT/GrantedScout/GrantedFlow"
FLOW="$FLOW_DIR/GrantedFlow.flow"

echo "Refreshing node schemas of the solution's functions"
cd "$FLOW_DIR"
for t in $(uip maestro flow registry list --local --limit 200 --output json \
  --output-filter "[?starts_with(NodeType,'uipath.core.function.')].NodeType" |
  node -e 'const d = JSON.parse(require("fs").readFileSync(0)).Data; console.log([].concat(d.Value ?? d).map((x) => x.NodeType ?? x).join(" "))'); do
  uip maestro flow registry get "$t" --local --output json > "$GEN/reg/$t.json"
done

echo "Building the flow"
node "$GEN/genflow.cjs" "$GEN" "$FLOW" build
uip maestro flow format "$FLOW" --output json > /dev/null
node "$GEN/genflow.cjs" "$GEN" "$FLOW" layout
node "$GEN/keys.cjs" "$ROOT/GrantedScout" project
node "$GEN/bindings.cjs" "$ROOT/GrantedScout"
uip maestro flow validate "$FLOW" --output json --output-filter Status
