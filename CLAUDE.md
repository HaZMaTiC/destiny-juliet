# J.U.L.I.E.T.

A local MCP server for Destiny 2 with zero third-party packages (Node 18 or newer, ESM). Do not add packages.

## Setting it up for a user

Follow `docs/SETUP.md`, especially its last section, "If you are Claude helping with this setup". In short: one step at a time, wait for confirmation, and never ask for, read, or print the user's API key, client id, client secret, tokens, or `.env`. The user runs `node src/cli.js setup` in their own Terminal, since it takes the keys through hidden prompts. Use `node src/cli.js doctor` to check progress.

## Working on the code

- Run the tests with `node --test`. They need no packages.
- The 67 tools in `contract/` are a frozen record used by the tests. New tools go in `src/schemas/extensions.json` with their code under `src/tools/`.
- After changing tool schemas or `docs/SETUP.md`, run `node docs/build.mjs` and commit `docs/index.html`. A test fails when it is stale.
- Never commit `.env`, `tokens.json`, `cache/`, `dim/`, or `exports/`. Check `git status` before every commit.
