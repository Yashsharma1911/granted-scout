# Granted

**Your X bookmarks, turned into a researched startup idea with a clickable prototype, every night, for about $1 a run.**

Every night at 2:00 AM IST (or whenever you like) Granted reads the posts you bookmarked on X and checks them against what YC and a16z say they want built. It writes a long list of venture candidates, shortlists three, researches them on the web, tries to kill each one, picks the survivor, sharpens it, re-checks the sharpened version, and writes an investor-style brief. Then it builds a clickable one-page prototype of the idea. Both are filed in your own idea library on GitHub Pages, and the brief lands in your inbox.

General AI assistants can't read your private bookmarks; Granted reads exactly what you saved.

See it running: **[yashsharma1911.github.io/granted](https://yashsharma1911.github.io/granted/)**

It runs on [UiPath Maestro](https://www.uipath.com/product/maestro): one flow, four agents and five small functions, deployed as a single solution. Strong models do the judging; a small model does the web lookups; the flow, not the model, decides how much research happens, which is what keeps it cheap.

## How a run works

```
Check the setup ─ Read X bookmarks ─ Recall past ideas ─ Read YC / a16z signals
  │
  ├─ VentureIdeate   6-8 candidates → shortlist 3, with 3 research questions each   (Sonnet 5)
  ├─ Researcher      9 web lookups in one parallel batch                            (Haiku 4.5)
  ├─ VentureJudge    red-team, score, pick, propose one sharpening change           (Opus 5)
  ├─ Researcher      2 lookups that test the change                                 (Haiku 4.5)
  ├─ VentureJudge    re-score on the evidence, write the brief and prototype spec    (Opus 5)
  │
  ├─ ToolBuilder     a one-file clickable prototype, checked before it ships         (Sonnet 5)
  │
  └─ Publish to your GitHub Pages library ─ Email the brief
     (anything that fails ends in a status email instead)
```

More detail: [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).

## Run your own

About 20 minutes to a first run.

**You need:** a UiPath [Automation Cloud](https://cloud.uipath.com) tenant (Community works) with Maestro, Agents and Integration Service, and Robot Units for serverless jobs (the five functions use them: check **Admin > Licenses**); a Gmail account; [Node.js](https://nodejs.org) 20+; the UiPath CLI (`npm install -g @uipath/cli`, then `uip login`); and the GitHub CLI (`gh auth login`), which lets setup create your library for you.

1. In UiPath, open **Integration Service > Connections** and, in the **Shared** folder, add a **Gmail** connection and a **UiPath GenAI Activities** connection.
2. Get the code:

   ```bash
   git clone https://github.com/Yashsharma1911/granted-scout && cd granted-scout
   ```

3. Run setup:

   ```bash
   node scripts/setup.mjs
   ```

   It finds your two connections, creates your idea library on GitHub Pages, deploys Granted into **Shared/Granted** with the schedule paused, asks for your email and a GitHub token (it shows you where to make one), and starts a **sample run** on built-in bookmarks. About 15 minutes later the brief is in your inbox.

When you like what you see, connect your own X bookmarks (`node scripts/x-auth.mjs`, [step 6 of the setup guide](docs/SETUP.md#6-connect-x)) and switch the schedule on (**Orchestrator > Shared/Granted > Triggers > Enable**). It runs every night at 2:00 IST unless you pass `--days`, `--time` and `--timezone` to setup.

Then make it yours: describe yourself in `scout/profile.md` in your library, list projects you admire in `scout/taste.md`, and see [docs/CUSTOMIZE.md](docs/CUSTOMIZE.md) for models, sources and schedule. Prefer to do each step by hand? [docs/SETUP.md](docs/SETUP.md) walks through them.

## What's in this repo

| Path | What it is |
|---|---|
| [`GrantedScout/`](GrantedScout/) | The UiPath solution: the flow, the agents and the functions |
| [`site/`](site/) | The library website, empty, to copy into your own repo |
| [`scripts/`](scripts/) | `setup.mjs` (does everything for a first run), plus `deploy.mjs`, `settings.mjs`, `x-auth.mjs` and `run-now.mjs` for each step on its own |
| [`tools/`](tools/) | How the flow file is generated, for changing the pipeline ([docs/DEVELOPING.md](docs/DEVELOPING.md)) |
| [`docs/`](docs/) | Setup, how it works, customising, troubleshooting |

## What it costs

Measured on a real run: **8 model calls, about 110k input and 43k output tokens, 11-20 web lookups.**

| How often | Your own API keys (list prices) | UiPath-hosted models |
|---|---|---|
| Every night (the default) | **~$33 a month** | ~55 Platform Units a month |
| Mon / Wed / Fri | ~$14 a month | ~24 Platform Units a month |
| Weekly (`--days MON`) | ~$5 a month | ~8 Platform Units a month |

That is about $1.10 a run: $0.99 for the scout (most of it the two Opus judging calls) and $0.12 for the prototype. On UiPath-hosted models you are charged per model call rather than per token (0.4 units for Opus, 0.2 for Sonnet, 0.16 for Haiku), so a run is about 1.9 units, which comes out of the monthly credits on UiPath Community. The five functions also run as short serverless jobs, which use a few Robot Units a run. Add under $1 a month for the X API (reading 10 of your own bookmarks a run); GitHub Pages and Gmail are free.

To spend even less, switch the judge to Sonnet 5 (about $0.60 a run; [CUSTOMIZE.md](docs/CUSTOMIZE.md#models)). Change the schedule with `--days` when you deploy, or on the trigger later. [docs/SETUP.md](docs/SETUP.md) shows how to try a run on sample bookmarks first.

## License

[MIT](LICENSE)
