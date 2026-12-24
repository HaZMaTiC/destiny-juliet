# J.U.L.I.E.T.

Joint Universal Lore, Intelligence, and Encryption Terminal. A local MCP server for Destiny 2 that talks straight to the Bungie.net API, with zero third-party packages. It serves 67 tools in a frozen contract plus read-only extension tools (triumphs, checklists, milestones, and an armor optimizer).

## Requirements

- macOS with Claude Desktop, Node 18 or newer, and Git. There is no `npm install`.
- Your own Bungie application (Private, OAuth client type Confidential, redirect URL `https://localhost:7777/callback`, scopes for reading Destiny 2 information and for moving or equipping gear). Never share its key or secret.

## Install

The full walkthrough, including creating the Bungie application, is in [docs/SETUP.md](docs/SETUP.md). You can also give it to Claude and ask it to guide you. In short:

1. Clone this repo: `git clone https://github.com/HaZMaTiC/destiny-juliet`. The maintainer keeps the code in iCloud Drive under `Developer`, and the guide does the same.
2. Put `BUNGIE_API_KEY`, `BUNGIE_CLIENT_ID`, and `BUNGIE_CLIENT_SECRET` in `~/Developer/destiny-juliet/.env`. That local runtime folder holds secrets, tokens, caches, and DIM state. Keep it outside iCloud, and it never goes in Git. Use `--home <folder>` on the commands below, or set `JULIET_HOME`, to put it elsewhere.
3. Run `node src/cli.js doctor` and fix what it reports.
4. Run `node src/cli.js auth` to sign in (paste-the-code).
5. Run `node src/cli.js register` to add JULIET to Claude's config (a backup is made), then fully quit Claude (Cmd+Q) and reopen it.

## Update

1. In the clone, run `git pull`.
2. Run `node --test` (about a second, no packages needed).
3. Fully quit Claude (Cmd+Q) and reopen it.

Releases are tagged (`v0.1.0` and so on). Use `git checkout <tag>` to stay on a release.

## Layout

- `src/mcp`: protocol loop and argument validator. `src/tools`: tool groups. `src/lib`: shared helpers. `src/schemas`: frozen tool and prompt schemas (`tools.json`, `prompts.json`) and extension tool schemas (`extensions.json`).
- `docs/`: `SETUP.md` (the step-by-step setup guide) and a simple page (`docs/index.html`, open it in a browser) with that guide and a tool reference. Rebuild the page with `node docs/build.mjs` after changing tool schemas or `SETUP.md`; a test checks it is current. `CLAUDE.md` in the repo root tells Claude how to help with setup and development.
- `contract/`: the tool contract captured from the server JULIET replaced, kept as a record and used by the tests.
- `leaderboard-data/` (not in the repo): optional World's First leaderboard files for the leaderboard tools. Put them in `<runtime folder>/leaderboard-data` or set `JULIET_LEADERBOARD_DIR`. Live leaderboards use RaidHub when configured.
- `test/`: tests on Node's own runner.

## Safety rules for write tools

- `equip_items`, `transfer_items`, `set_lock`, `set_sockets`, and `set_perks` apply when `dryRun` is omitted, so pass `dryRun: true` to preview. `set_dim` previews by default.
- `equip_loadout`, `snapshot_loadout`, `rename_loadout`, `clear_loadout`, and `pull_from_postmaster` have no dry run.
- Nothing dismantles items. DIM loadouts are read-only.
- Bungie reads lag writes by one to three minutes, so retry a follow-up that says "already there".

## License

MIT, see `LICENSE` and `NOTICE` (credits to Destiny Zen and the original destiny2-mcp-server).

## Never commit

`.env`, `tokens.json`, `cache/`, `dim/`, and `exports/` are in `.gitignore`. Check `git status` before every commit.
