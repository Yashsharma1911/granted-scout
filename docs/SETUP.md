# Setting up Granted

About an hour, most of it creating accounts and tokens. Every command runs from the root of this repo.

> **Shortcut:** `node scripts/setup.mjs` does steps 2, 4, 5 and 7 for you (it creates the library with the GitHub CLI, deploys with the schedule paused, saves your settings and starts a sample run). You still add the two connections (step 3) first, and connect X (step 6) when you want your real bookmarks. This guide is the same thing step by step.

## 1. What you need

| | What | Why |
|---|---|---|
| UiPath | An [Automation Cloud](https://cloud.uipath.com) tenant with **Maestro**, **Agents**, **Integration Service**, serverless robots and **Robot Units** (each function step runs as a short serverless job; check **Admin > Licenses**), and the Anthropic models enabled in the **AI Trust Layer** (Granted uses `claude-opus-5`, `claude-sonnet-5` and `claude-haiku-4-5`). UiPath Community works. | Runs the flow, the agents and the functions |
| X | A [developer account](https://developer.x.com) with API access that includes reading bookmarks | Reads your newest bookmarks |
| GitHub | An account | Hosts your idea library on GitHub Pages |
| Gmail | A Gmail account | Sends the morning brief |
| Your machine | [Node.js](https://nodejs.org) 20 or newer, and the UiPath CLI: `npm install -g @uipath/cli`, then `uip login` (it installs its tool plug-ins on first use) | Runs the setup scripts |

Can't use one of the models? See [CUSTOMIZE.md](CUSTOMIZE.md#models) before you deploy.

## 2. Create your library

The library is a static site in its own GitHub repo. The agent commits each run's idea there.

1. Create a new **public** repo, for example `granted-library`, with no README.
2. Copy everything in this repo's [`site/`](../site/) folder into it and push:

   ```bash
   cp -R site/ ../granted-library/ && cd ../granted-library
   git init -b main && git add . && git commit -m "Start my Granted library"
   git remote add origin https://github.com/<you>/granted-library.git && git push -u origin main
   ```

3. In the repo, open **Settings > Pages**, set **Source** to *Deploy from a branch*, branch `main`, folder `/ (root)`. A minute later the empty library is live at `https://<you>.github.io/granted-library/`.
4. Edit `scout/profile.md` (who you are, how much time you have, what you won't build) and `scout/taste.md` (projects you admire and why). The scout reads both on every run; the better they are, the better the ideas. You can change them any time.
5. Create a token for the agent: **Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token**. Give it access to **only** the library repo, with **Contents: Read and write**. Keep the page open; you'll paste the token in step 5.

## 3. Connect Gmail and GenAI Activities

In UiPath, open **Integration Service > Connections** and, in the **Shared** folder:

1. **Add connection > Gmail**, and sign in with the account that should send the brief. Note the connection's name (usually your email address).
2. **Add connection > UiPath GenAI Activities**. This gives the Researcher agent its Web Summary tool. Leave its name as `UiPath GenAI Activities`.

If you put either connection in another folder, pass that folder to the deploy script with `--gmail-folder` or `--genai-folder`.

## 4. Deploy

```bash
node scripts/deploy.mjs --gmail "you@gmail.com"
```

This installs the functions' packages, packs the solution, publishes it to your tenant and deploys it into a new folder, **Shared/Granted**, with both connections linked and the run scheduled. By default it runs every night at 02:00 India Standard Time (about $33 a month). `--days` takes `daily` (the default), a list such as `MON,WED,FRI`, or `MON` for one run a week (about $5 a month); `--time` takes a time like `07:00`; see [What it costs](../README.md#what-it-costs). `--timezone` takes a Windows time zone name such as `UTC`, `Pacific Standard Time` or `W. Europe Standard Time`. Add `--paused` to deploy with the schedule off while you try it out (step 7), and `--name` / `--parent` to deploy somewhere other than `Shared/Granted`.

It ends with `Done: Granted 1.0.0 is live in Shared/Granted`. If it stops with *needs setup to activate*, a connection wasn't linked: check its name and folder ([TROUBLESHOOTING.md](TROUBLESHOOTING.md#deploy)).

## 5. Save your settings

```bash
node scripts/settings.mjs --folder Shared/Granted
```

It asks for four things and saves each as an Orchestrator asset in the deployment's folder:

| Asset | What to enter |
|---|---|
| `Granted_Email_To` | Where the morning brief goes |
| `GitHub_Granted_Owner` | Your GitHub user or organisation |
| `GitHub_Granted_Repo` | The library repo's name, e.g. `granted-library` |
| `GitHub_Granted_Token` | The token from step 2 (typed without echo; saved as a secret asset) |

It also asks for a library URL, only needed if you serve the library from a custom domain. Run it again any time to change a value; Enter keeps the current one.

## 6. Connect X

1. In the [X developer portal](https://developer.x.com), open your app's **User authentication settings** and set up **OAuth 2.0**:
   - **Type of app**: *Native App* (a public client; the script never needs a client secret)
   - **Callback URI**: `http://127.0.0.1:8765/callback`
   - **Website URL**: anything, for example your library's address
2. Copy the **OAuth 2.0 Client ID** from **Keys and tokens**.
3. Run:

   ```bash
   node scripts/x-auth.mjs --client-id <your client id> --folder Shared/Granted
   ```

   Your browser opens X; approve read access to your bookmarks. The script saves your X user id and a refresh token as assets in the folder. Tokens are never printed or written to disk.

4. **Let the robot rotate the token.** X issues a new refresh token every time one is used, so the robot that runs Granted's jobs must be allowed to **edit** assets in the deployment's folder. In Orchestrator, as an administrator:
   - **Tenant > Roles > Add role > Folder role**, name it `Granted asset updater`, and give it **Assets: View** and **Edit**.
   - Open the folder **Shared/Granted > Assign account or group**, pick the robot account your serverless jobs run as (often *Default Robot*), and give it that role next to the role it already has.

   Without this, the first run reads your bookmarks and then fails to save the new token, and you have to run `x-auth.mjs` again.

## 7. Try a sample run

```bash
node scripts/run-now.mjs --folder Shared/Granted --samples
```

A sample run uses a few built-in bookmarks instead of X and files its ideas on the `catalog-test` branch of your library, never on `main`, so nothing appears on your public site. It takes about 15 minutes. You get either the brief or a status email that says which step failed and why. Follow it live in **Orchestrator > Maestro > Instances**.

When that works, do one live run (`run-now.mjs` without `--samples`), or just wait for the schedule. If you deployed with `--paused`, switch the trigger on: **Shared/Granted > Triggers > GrantedFlow_TimeTrigger > Enable**.

## Updating

Pull this repo, then:

```bash
node scripts/deploy.mjs --upgrade
```

Your settings, connections and schedule stay as they are. If you are running a paused trial, pass `--paused` again: an upgrade can switch the trigger back on.
