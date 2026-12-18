# Troubleshooting

Most runs that go wrong end in a **status email** naming the step that failed and its error. For more, open **Orchestrator > Maestro > Instances** in the deployment's folder and click the run: the failed step is marked, and its incident holds the full message.

## Deploy

| Symptom | Fix |
|---|---|
| `deploy.mjs` stops with *needs setup to activate* and names a connection | The Gmail or GenAI Activities connection wasn't found under that name and folder. Check **Integration Service > Connections**, then uninstall the half-made deployment (`uip solution deploy uninstall Granted --yes`) and run `deploy.mjs` again with the right `--gmail` / `--gmail-folder` / `--genai` / `--genai-folder`. |
| *Package 'GrantedScout' is already deployed* | You already have a deployment. Use `deploy.mjs --upgrade` to update it, or pass `--another --name <new name>` for a second, separate copy. |
| `pack` fails in a function project | Delete that project's `node_modules` and run `deploy.mjs` again; it reinstalls them. |
| An agent fails at once with a model error | That model isn't enabled in your tenant's AI Trust Layer. Enable it, or switch the agent's model ([CUSTOMIZE.md](CUSTOMIZE.md#models)). |
| An agent fails with *Claude declined to respond due to safety concerns* | A safety false positive on that night's bookmarks, most likely on an Opus step. The next run usually passes; if one step keeps failing, switch it to `anthropic.claude-sonnet-5`. |

## The first steps

| Symptom | Fix |
|---|---|
| The run fails at **Check the setup**: *Setup is incomplete: … missing* | Run `node scripts/settings.mjs --folder <deployment folder>`. The assets must be in the deployment's own folder, not in Shared. |
| Status email: **Read my X bookmarks** failed, *Asset X_Granted_OAuth was not found* | Run `scripts/x-auth.mjs` ([SETUP.md](SETUP.md#6-connect-x)). |
| Status email: *X token refresh failed* / *invalid_request* | The saved X token is no longer valid, usually because a rotated token couldn't be saved. Fix the robot's asset permission ([SETUP.md](SETUP.md#6-connect-x), point 4), then run `x-auth.mjs` again. |
| *Saving the rotated X refresh token … failed (403)* | Same cause: the robot can read assets in the folder but not edit them. |
| X answers 402 or 429 | Your X API plan has no credit left, or you hit its rate limit. Check the developer portal. |

## Scouting and building

| Symptom | Fix |
|---|---|
| *Recalling past ideas failed* in the brief | The GitHub token can't read the repo, or `data/ideas.json` is missing. Check the token's repo access, and that the library repo has the files from `site/`. |
| *Reading investor signals failed* in the brief | A source page changed layout or blocked the request. The run carries on; see [CUSTOMIZE.md](CUSTOMIZE.md#change-the-investor-signals) to change sources. |
| Status email: nothing worth filing | The pick didn't reach 6. The email has the judge's reasoning. A richer `scout/profile.md` and `taste.md`, and more varied bookmarks, help most. |
| Status email: the pick is already in the library | The judge landed on a past idea. It happens when bookmarks repeat a theme; it passes. |
| Status email: the prototype failed its check twice | ToolBuilder's HTML had network calls, was too large or incomplete. The brief is in the email; the next run tries again. |

## Publishing and email

| Symptom | Fix |
|---|---|
| **Publish to GitHub Pages** fails with 401 or 403 | The token expired or lacks **Contents: Read and write** on the library repo. Make a new one and save it with `settings.mjs`. |
| Published, but the site doesn't show it | GitHub Pages takes a minute or two. Check **Settings > Pages** is set to `main` / root. Sample runs publish to `catalog-test`, which the site doesn't serve. |
| No email at all | Check the Gmail connection is still connected in Integration Service, and `Granted_Email_To`. |
