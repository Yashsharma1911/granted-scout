# How Granted works

Granted is one UiPath solution, `GrantedScout`, deployed into one Orchestrator folder. Its flow, `GrantedFlow`, runs on its schedule (every night at 2:00 IST by default) and calls the solution's own agents and functions. Open the flow in Studio Web to see it drawn in five coloured lanes.

## 1 · Gather

| Step | Kind | What it does |
|---|---|---|
| Check the setup | `CheckSetup` function | Reads the settings assets. If one is missing, the run stops here and the job's error lists what to create. |
| Read my X bookmarks | `XBookmarks` function | Refreshes the X token (and saves the rotated one), then reads your 10 newest bookmarks with their links, quoted posts and image alt text. On a sample night the flow uses built-in bookmarks instead. |
| Recall past ideas | `RecallIdeas` function | Reads `data/ideas.json` from your library, so the scout never repeats an idea, plus `scout/profile.md` and `scout/taste.md`. If it fails, the night carries on without memory and the brief says so. |
| Read investor signals | `InvestorSignals` function | Reads YC's [Requests for Startups](https://www.ycombinator.com/rfs) (the newest season) and a16z's yearly Big Ideas (it tries next year's list first, so a new one is picked up as soon as it is published). If it fails, the night carries on without them. |

## 2 · Scout

A fixed pipeline of three agents. The flow, not a model, decides how much research happens, so a run costs the same every time and the expensive model only does the judging.

| Step | Agent and model | What it does |
|---|---|---|
| Shortlist | **VentureIdeate**, Sonnet 5, one call, no tools | Writes 6 to 8 candidates from several angles (a painful manual workflow, a new capability applied to a buyer outside software, the boring step next to a hot category, an investor signal a bookmark gives a way into), shortlists the three with the highest ceilings, and writes three research questions for each: the killer check, the gap, the evidence. |
| Research | **Researcher**, Haiku 4.5 | Sends those nine questions to Web Summary (UiPath GenAI Activities) in one parallel batch and condenses each answer, keeping names, prices, numbers and source URLs. |
| Judge | **VentureJudge**, Opus 5, one call, no tools | Red-teams each candidate against its findings, scores the survivors, picks one, and proposes one sharpening change to its weakest criteria, with two questions that would test it. |
| Test the change | **Researcher** | Answers those two questions. |
| Final judgement | **VentureJudge** | Applies the change only if the evidence supports it, re-scores only what the evidence supports, and writes the brief and the prototype spec. Retries once after 30 seconds if it fails. |

Ventures are scored on pain, market pull, timing, gap and wedge. 7.5 or more is *Dig deeper*, 6 to 7.4 is *Watch*, under 6 is not filed. A criterion the research did not check cannot score above 7, and every URL in a brief has to come from the research, a bookmark or an investor signal.

Investor signals aim the shortlist: at least two candidates must pair a signal with a pain from your bookmarks. A signal is a hypothesis about demand, so it only lifts a score once the research confirms it.

Then the flow checks the pick is not already in your library, and that it is worth building.

## 3 · Build

**ToolBuilder** (Sonnet 5) turns the pick's spec into one self-contained HTML file: no backend, no network calls, under 60 KB. A script checks it, and asks for a rebuild once if it fails.

## 4 · Publish & email

**PublishToGitHub** files the prototype, the brief and the updated index in your library in a single commit, and GitHub Pages serves them. The flow then writes the brief and sends it with your Gmail connection.

Any step that cannot recover, or a run with nothing worth filing, ends in a status email instead, so every run ends with an email.

## Where things live

| Thing | Where |
|---|---|
| Settings and X tokens | Assets in the deployment's folder |
| Ideas, prototypes, your profile and taste | Your library repo (`main`; sample runs use `catalog-test`) |
| Run history | Orchestrator > Maestro > Instances, in the deployment's folder |

## Privacy

Your bookmarks, profile and taste go to the models your UiPath tenant uses, and the research questions go to the GenAI Activities search provider. The library is public, so the briefs and prototypes are too. Nothing is sent anywhere else.
