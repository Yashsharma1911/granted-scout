# My Granted library

A [Granted](https://github.com/Yashsharma1911/granted-scout) flow reads my newest X bookmarks on a schedule, scouts the best venture in them, researches it on the web, builds a clickable one-page prototype and files both here.

| Path | What it is |
|---|---|
| `index.html`, `assets/` | The library website |
| `data/ideas.json` | The index of every idea |
| `data/ideas/<id>.json` | One idea's full brief |
| `ideas/<id>/` | That idea's prototype |
| `scout/profile.md`, `scout/taste.md` | What the scout knows about me and the companies I admire; edit these to steer it |

The agent commits here after every run. Test runs go to the `catalog-test` branch, never `main`.
