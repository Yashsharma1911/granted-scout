# Changing the pipeline

## Layout

```
GrantedScout/            the UiPath solution (GrantedScout.uipx)
  GrantedFlow/           the flow
    GrantedFlow.flow     written by tools/build-flow.sh, which also reads it: don't delete it
    <uuid>/agent.json    one folder per agent step: prompt, model, settings, output fields
  CheckSetup/  XBookmarks/  RecallIdeas/  InvestorSignals/  PublishToGitHub/   TypeScript functions
  resources/             the solution's resources (processes, connections, packages)
tools/
  build-flow.sh          regenerates GrantedFlow.flow
  flowgen/genflow.cjs    the flow's steps, edges and lanes
  flowgen/scripts/       the JavaScript run by the flow's script steps
  flowgen/bindings.cjs   writes GrantedFlow's bindings_v2.json and runtime dependencies
  flowgen/keys.cjs       keys the function steps by project id (editor) or name (deployment)
  flowgen/reg/           node schemas the generator reads (refreshed by build-flow.sh)
```

The agents are built into the flow. `VentureJudge` and `Researcher` each run twice, so each has two folders:

| Step | Agent | Folder in `GrantedScout/GrantedFlow/` |
|---|---|---|
| Shortlist three candidates | VentureIdeate | `7804e988-bc26-4f30-a52d-7d9c6b2ebc04` |
| Research the shortlist | Researcher | `08aad982-6ba2-41e4-8ba2-7fc66c63108c` |
| Judge and pick | VentureJudge | `5f6a6056-e260-4306-82dc-8cf6db7979f6` |
| Test the sharpening | Researcher | `37fb1d53-1e51-4ed9-91ef-875788163e81` |
| Sharpen and write the brief | VentureJudge | `3332aec7-6dd0-4753-95f1-69337ba1c8df` |
| Build prototype | ToolBuilder | `ee64ded8-46ce-4bde-8d7b-031c6b1259ee` |

## Change a function

Edit `GrantedScout/<Function>/functions/*.ts`. If you change its inputs or outputs, run `uip function pack <any dir>` in the project (to refresh `entry-points.json`) and then `tools/build-flow.sh`. Deploy with `node scripts/deploy.mjs --upgrade`.

## Change an agent

In VS Code, open the flow and click the agent step to see its prompt and model. Or edit the `agent.json` in its folder (table above) with the flow closed. The package is built from `agent.json`. Then check it:

```bash
uip agent validate GrantedScout/GrantedFlow/<uuid> --inline-in-flow
```

- For `VentureJudge` and `Researcher`, make the same change in both folders. Their prompts differ only where the step does: `VentureJudge`'s mode (draft or final), and how many questions `Researcher` may answer (nine or two).
- Describe each output field under OUTPUT FIELDS at the end of the system prompt. The VS Code editor removes descriptions from `outputSchema` when it opens the flow.
- Don't run `uip agent refresh` on these folders. In our test (CLI 1.207) it removed the step's `errorHandlingEnabled` switch from the flow, and without it a failed agent can stop the run before the status email. If you did run it, `tools/build-flow.sh` puts the switch back.
- An agent's inputs must be plain references to another step's output. That is why "Gather scout inputs" and "Gather build inputs" exist: they supply the values that need a fallback.

## Change the flow

Edit `tools/flowgen/genflow.cjs` or a script in `tools/flowgen/scripts/`, then:

```bash
tools/build-flow.sh
```

It refreshes the node schemas of the solution's functions, builds the flow (keeping the agent and Gmail steps as they are), lays it out with `uip maestro flow format`, draws the lanes, writes the bindings and validates the result. It needs no login. Then `node scripts/deploy.mjs --upgrade`, and try it with `node scripts/run-now.mjs --folder <folder> --samples`.

Things the generator does on purpose:

- **The research budget lives in the flow.** A research agent given a budget in its prompt overspends it (in tests Sonnet 5 made 27 lookups against a budget of 12 and never finished). So VentureIdeate writes the questions, Researcher only answers a fixed list, and VentureJudge has no tools.
- **Agents return text and plain lists.** An output field that is a list of objects came back empty from the low-code agent runtime in tests, so the shortlist and the findings travel as text.
- **The prototype check trims the page.** A model sometimes writes the rest of its tool call after `</html>`; the check keeps the document up to its last `</html>` and publishes what it checked.
- **Functions are keyed by project id here, and by name in a deployment.** The VS Code editor only keeps a function step's link when it is keyed by the function's project id; on save it deletes the others. A solution deploy finds the function by name instead (with the id, or with an empty-string folder, jobs failed with *Undefined process* in our tests). So `tools/flowgen/keys.cjs` switches between the two: `build-flow.sh` writes ids, and `deploy.mjs` packs a temporary copy that uses names. Deploy with `deploy.mjs`, not with a plain `uip solution pack`.
- **Functions run inside a small subflow.** The flow would pass the step's error-handling switch to the function as an input, and the functions reject unknown inputs; the subflow catches the failure instead.

## Check a build without deploying

```bash
node scripts/deploy.mjs --check
```
