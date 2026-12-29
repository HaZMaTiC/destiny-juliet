# J.U.L.I.E.T.

Joint Universal Lore, Intelligence, and Encryption Terminal. A local MCP server for Destiny 2 that talks straight to the Bungie.net API, with zero third-party packages. It serves 67 tools in a frozen contract plus extension tools (triumphs, checklists, milestones, an armor optimizer, and a Ghost Armorer vendor sweep).

## Requirements

- macOS with Claude Desktop, Node 18 or newer, and Git. There is no `npm install`.
- Your own Bungie application (Private, OAuth client type Confidential, redirect URL `https://localhost:7777/callback`, scopes for reading Destiny 2 information and for moving or equipping gear). Never share its key or secret.

## Install

The full walkthrough, including creating the Bungie application, is in [docs/SETUP.md](docs/SETUP.md). You can also give it to Claude and ask it to guide you. In short:

1. Clone this repo: `git clone https://github.com/HaZMaTiC/destiny-juliet`. The maintainer keeps the code in iCloud Drive under `Developer`, and the guide does the same.
2. Run `node src/cli.js setup`. It shows the Bungie application form values, takes your three keys through hidden prompts, saves them privately in `~/Library/Application Support/JULIET/.env`, checks the setup, signs you in, and adds JULIET to Claude's config (a backup is made). Use `--home <folder>` or set `JULIET_HOME` to keep that runtime folder elsewhere. It holds secrets, tokens, caches, and DIM state, so keep it outside iCloud, and it never goes in Git.
3. Fully quit Claude (Cmd+Q) and reopen it.

The individual commands (`doctor`, `auth`, `register`, `unregister`) still work on their own.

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

## Credits

Perk and mod descriptions come from [Clarity](https://d2clarity.com), the community-verified Destiny 2 tooltip database ([Database-Clarity](https://github.com/Database-Clarity/Live-Clarity-Database)). The data is Clarity's, not this project's. JULIET downloads it on each user's machine, shows it unmodified, and credits Clarity in the tool output. Send tooltip feedback to [Clarity's Discord](https://d2clarity.com/discord), and consider [supporting Clarity](https://url.d2clarity.com/ko-fi).

## License

MIT, see `LICENSE` and `NOTICE` (credits to Destiny Zen and the original destiny2-mcp-server).

## Never commit

`.env`, `tokens.json`, `cache/`, `dim/`, and `exports/` are in `.gitignore`. Check `git status` before every commit.
