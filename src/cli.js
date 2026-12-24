#!/usr/bin/env node
// Commands: auth, doctor, register, unregister. Usage: node src/cli.js <command> [--home DIR] [--config FILE] [--dry-run]
import path from 'node:path';
import { loadEnvFile } from './env.js';
import { resolveHome } from './config.js';
import { BungieOAuth } from './auth/oauth.js';
import { runSignIn, DEFAULT_REDIRECT } from './auth/signin.js';
import { runDoctor, formatDoctor, ENTRY_FILE } from './doctor.js';
import { registerServer, unregisterServer, buildEntry, defaultConfigPath } from './claude-config.js';

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--home' || a === '--config') opts[a.slice(2)] = argv[++i];
    else if (a === '--help' || a === '-h') opts.help = true;
    else opts._.push(a);
  }
  return opts;
}

const HELP = `J.U.L.I.E.T. commands
  auth          sign in to Bungie (paste-the-code)
  doctor        check this machine and say what to fix
  register      add JULIET to Claude's config (backs it up first)
  unregister    remove JULIET from Claude's config
Options: --home <runtime folder>   --config <Claude config file>   --dry-run
Runtime folder: --home, else JULIET_HOME, else ~/Developer/destiny-juliet`;

export async function main(argv, { out = (s) => process.stdout.write(s + '\n'), err = (s) => process.stderr.write(s + '\n') } = {}) {
  const opts = parseArgs(argv);
  const cmd = opts._[0];
  if (!cmd || opts.help) { out(HELP); return cmd ? 0 : 1; }
  const env = { ...process.env };
  if (opts.home) env.JULIET_HOME = opts.home;
  const home = resolveHome(env);
  loadEnvFile(path.join(home, '.env'), env);
  try {
    if (cmd === 'auth') {
      const { BUNGIE_CLIENT_ID: id, BUNGIE_CLIENT_SECRET: secret } = env;
      if (!id || !secret) throw new Error(`Missing BUNGIE_CLIENT_ID or BUNGIE_CLIENT_SECRET. Add them to ${path.join(home, '.env')}.`);
      const oauth = new BungieOAuth({ clientId: id, clientSecret: secret, tokenFile: env.JULIET_TOKEN_FILE || path.join(home, 'tokens.json') });
      const t = await runSignIn(oauth, { redirect: env.BUNGIE_REDIRECT_URL || DEFAULT_REDIRECT });
      out(`\nSigned in as Bungie.net member ${t.membership_id}.`);
      out(`Tokens saved to ${oauth.tokenFile}`);
      out(`Sign-in lasts until ${new Date(t.refresh_expires_at).toLocaleString()}.`);
      out('Restart the Claude desktop app so JULIET picks up the sign-in.');
      return 0;
    }
    if (cmd === 'doctor') {
      const checks = await runDoctor({ home, configFile: opts.config || defaultConfigPath() });
      out(formatDoctor(checks));
      return checks.every((c) => c.ok) ? 0 : 1;
    }
    if (cmd === 'register') {
      const r = registerServer({ file: opts.config || defaultConfigPath(), entry: buildEntry({ entryFile: ENTRY_FILE, home }), dryRun: opts.dryRun });
      out(`${opts.dryRun ? '[dry run] ' : ''}${r.action}: ${r.key} in ${r.file}`);
      out(JSON.stringify(r.entry, null, 2));
      out(`Other servers left untouched: ${r.others.join(', ') || 'none'}`);
      if (r.backup) out(`Backup of the previous config: ${r.backup}`);
      if (!opts.dryRun && r.action !== 'unchanged') out('Quit Claude with Cmd+Q and reopen it to load JULIET.');
      return 0;
    }
    if (cmd === 'unregister') {
      const r = unregisterServer({ file: opts.config || defaultConfigPath(), dryRun: opts.dryRun });
      out(`${r.action}: ${r.key} in ${r.file}${r.backup ? `\nBackup: ${r.backup}` : ''}`);
      return 0;
    }
    err(`Unknown command "${cmd}".\n${HELP}`);
    return 1;
  } catch (e) {
    err(`Error: ${e.message}`);
    return 1;
  }
}

import { fileURLToPath } from 'node:url';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).then((c) => process.exit(c));
