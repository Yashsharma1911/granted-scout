# Making Granted yours

## Steer the scout

The best lever is in your library repo, not in this one:

- **`scout/profile.md`**: your skills, your time, what you want from a venture, and what you will not build. The scout judges effort and fit against it.
- **`scout/taste.md`**: companies and products you admire, one or two lines each on why they worked. The scout calibrates what a good opportunity looks like to you against it.

Both are read fresh on every run, so a change shows up in the next brief.

## Change the schedule

**Shared/Granted > Triggers > GrantedFlow_TimeTrigger > Edit** in Orchestrator. The days, time and time zone set by `deploy.mjs --days --time --timezone` are only the starting point. Each run costs about $1.10 on your own API keys ([What it costs](../README.md#what-it-costs)).

## Change the investor signals

By default the scout reads YC's Requests for Startups and a16z's Big Ideas. To change the list, create a Text asset **`Granted_Signal_Sources`** in the deployment's folder holding a JSON array:

```json
[
  { "kind": "yc_rfs", "firm": "YC", "url": "https://www.ycombinator.com/rfs" },
  { "kind": "a16z_ideas", "firm": "a16z", "url": "https://a16z.com/newsletter/big-ideas-{year}-part-{part}/" },
  { "kind": "feed", "firm": "Sequoia", "name": "Sequoia Perspectives", "url": "https://example.com/feed.xml" }
]
```

`feed` reads any RSS feed (posts from the last 60 days). Some hosts block requests from UiPath's cloud (Substack answers 403, for example); a source that fails is skipped and named in the brief.

## Models

| Agent | Model | Why |
|---|---|---|
| VentureIdeate | `anthropic.claude-sonnet-5` | One call that reads everything and writes the shortlist |
| Researcher | `anthropic.claude-haiku-4-5-20251001-v1:0` | Mechanical: run the questions, condense the answers |
| VentureJudge | `claude-opus-5` | The judgement, the sharpening and the brief: where quality comes from |
| ToolBuilder | `anthropic.claude-sonnet-5` | Writes the one-file prototype |

To change one, set `settings.model` in the agent's `agent.json` to a name from `uip agent model list` (which folder is which: [DEVELOPING.md](DEVELOPING.md#layout)), then `node scripts/deploy.mjs --upgrade`. The two VentureJudge calls are about 85% of a run's cost: on `anthropic.claude-sonnet-5` a run costs about $0.60 instead of $1.10, with somewhat less sharp briefs. In a test, Opus 5 declined (a safety false positive) on the shortlist step for a batch of security-related bookmarks, which is one reason that step runs on Sonnet.

## Prompts

The agents are built into the flow. Each one's instructions are the system prompt in its `agent.json` (the `messages` entry with role `system`); [DEVELOPING.md](DEVELOPING.md#layout) lists which folder belongs to which step. `VentureJudge` and `Researcher` run twice, so change both of their copies. Keep the output fields as they are, since the flow reads them.

## Read more or fewer bookmarks

The flow reads your 10 newest bookmarks a run (each costs X API credit). The number is `max_results` in `tools/flowgen/genflow.cjs`; change it and rebuild the flow ([DEVELOPING.md](DEVELOPING.md)).

## Send the brief somewhere else

`Granted_Email_To` takes one address; run `node scripts/settings.mjs` again to change it. To use Outlook instead of Gmail, replace the two Gmail steps in the flow with Outlook's *Send Email* in Studio Web.

## A custom domain

Point your domain at GitHub Pages as GitHub describes, then set `Granted_Library_Url` with `settings.mjs` so the brief links to the right place.
