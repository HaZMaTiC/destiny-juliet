# J.U.L.I.E.T.

Joint Universal Lore, Intelligence, and Encryption Terminal. A local MCP server for Destiny 2 that talks straight to the Bungie.net API, with zero third-party packages. It serves 67 tools in a frozen contract plus read-only extension tools (triumphs, checklists, milestones, and an armor optimizer).

## Requirements

- macOS with Claude Desktop, and Node 18 or newer. There is no `npm install`.
- Your own Bungie application (Private, OAuth client type Confidential, redirect URL `https://localhost:7777/callback`, scopes Read Destiny 2 information plus Move or equip). Never share its key or secret.

## Install

1. Clone this repo to a folder outside any synced drive: `git clone https://github.com/HaZMaTiC/destiny-juliet`.
2. Make a separate runtime folder for secrets and state (for example `~/Developer/destiny-juliet`). It holds `.env`, tokens, caches, and DIM state, and never goes in Git.
3. Put `BUNGIE_API_KEY`, `BUNGIE_CLIENT_ID`, and `BUNGIE_CLIENT_SECRET` in the runtime folder's `.env`.
4. Run `node src/cli.js doctor --home <runtime folder>` and fix what it reports.
5. Run `node src/cli.js auth --home <runtime folder>` to sign in (paste-the-code).
6. Run `node src/cli.js register --home <runtime folder>` to add JULIET to Claude's config (a backup is made), then fully quit Claude (Cmd+Q) and reopen it.

## Update

1. In the clone, run `git pull`.
2. Run `node --test` (about a second, no packages needed).
3. Fully quit Claude (Cmd+Q) and reopen it.

Releases are tagged (`v0.1.0` and so on). Use `git checkout <tag>` to stay on a release.

## Layout

- `src/mcp`: protocol loop and argument validator. `src/tools`: tool groups. `src/lib`: shared helpers. `src/schemas`: frozen tool and prompt schemas (`tools.json`, `prompts.json`) and extension tool schemas (`extensions.json`).
- `docs/`: a simple page (`docs/index.html`, open it in a browser) with the install guide and a tool reference. Rebuild it with `node docs/build.mjs` after changing tool schemas; a test checks it is current.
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
