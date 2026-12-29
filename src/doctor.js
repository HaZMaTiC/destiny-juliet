// Checks that a machine is ready to run JULIET and says what to fix. Never prints secrets, only whether they look right.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from './env.js';
import { findEntry, defaultConfigPath } from './claude-config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ENTRY_FILE = path.join(here, 'index.js');

export async function runDoctor({ home, configFile = defaultConfigPath(), fetchImpl = globalThis.fetch, offline = false } = {}) {
  const checks = [];
  const add = (ok, name, detail, fix) => checks.push({ ok, name, detail, fix });

  const major = Number(process.versions.node.split('.')[0]);
  add(major >= 18, 'Node 18 or newer', `${process.version} at ${process.execPath}`, 'Install a current Node (https://nodejs.org) and run this again.');

  let homeOk = false;
  try {
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    fs.accessSync(home, fs.constants.W_OK);
    homeOk = true;
  } catch { /* reported below */ }
  add(homeOk, 'Runtime folder is writable', home, `Create ${home} or pass --home <folder>.`);
  if (/Mobile Documents|CloudDocs|iCloud/i.test(home)) add(false, 'Runtime folder is outside iCloud', home, 'Keep secrets, tokens, and caches off iCloud. Use a local folder such as ~/Library/Application Support/JULIET.');

  let env = {};
  const envFile = path.join(home, '.env');
  try { env = parseEnv(fs.readFileSync(envFile, 'utf8')); } catch { /* reported below */ }
  add(Object.keys(env).length > 0, '.env file found', envFile, `Create ${envFile} with BUNGIE_API_KEY, BUNGIE_CLIENT_ID, and BUNGIE_CLIENT_SECRET.`);
  add(/^[a-f0-9]{32}$/i.test(env.BUNGIE_API_KEY ?? ''), 'BUNGIE_API_KEY looks valid', 'a 32 character hex string', 'Copy the API key from your Bungie application page into .env.');
  add(Boolean(env.BUNGIE_CLIENT_ID) && Boolean(env.BUNGIE_CLIENT_SECRET), 'OAuth client id and secret present', 'needed for sign-in and account tools', 'Add BUNGIE_CLIENT_ID and BUNGIE_CLIENT_SECRET from your Bungie application page.');
  try {
    const mode = fs.statSync(envFile).mode & 0o077;
    add(mode === 0, '.env is private to you', envFile, `Run: chmod 600 "${envFile}"`);
  } catch { /* no file, already reported */ }

  const tokenFile = env.JULIET_TOKEN_FILE || path.join(home, 'tokens.json');
  try {
    const t = JSON.parse(fs.readFileSync(tokenFile, 'utf8'));
    const left = (t.refresh_expires_at - Date.now()) / 86400000;
    add(left > 0, 'Signed in to Bungie', left > 0 ? `sign-in valid for another ${Math.floor(left)} days` : 'sign-in has expired', 'Run: node src/cli.js auth');
    if (left > 0 && left < 14) add(false, 'Sign-in not close to expiring', `${Math.floor(left)} days left`, 'Run: node src/cli.js auth to renew.');
  } catch {
    add(false, 'Signed in to Bungie', `no tokens at ${tokenFile}`, 'Run: node src/cli.js auth');
  }

  const entry = findEntry(configFile);
  add(Boolean(entry), 'Registered in Claude config', configFile, 'Run: node src/cli.js register');
  if (entry) {
    add(fs.existsSync(entry.command), 'Claude config points at a Node that exists', entry.command, 'Run: node src/cli.js register to refresh it.');
    add(entry.args?.[0] === ENTRY_FILE, 'Claude config points at this code folder', entry.args?.[0] ?? 'none', 'Run: node src/cli.js register to point it here.');
    add(entry.env?.JULIET_HOME === home, 'Claude config uses this runtime folder', entry.env?.JULIET_HOME ?? 'not set', 'Run: node src/cli.js register --home <folder>.');
  }

  if (!offline && /^[a-f0-9]{32}$/i.test(env.BUNGIE_API_KEY ?? '')) {
    try {
      const res = await fetchImpl('https://www.bungie.net/Platform/Destiny2/Manifest/', { headers: { 'X-API-Key': env.BUNGIE_API_KEY }, signal: AbortSignal.timeout(15000) });
      const body = await res.json();
      add(body.ErrorCode === 1, 'Bungie accepts the API key', body.ErrorCode === 1 ? 'manifest request succeeded' : `${body.ErrorStatus}: ${body.Message}`, 'Check the key on your Bungie application page.');
    } catch (err) {
      add(false, 'Bungie reachable', String(err.message ?? err), 'Check your internet connection and try again.');
    }
  }
  return checks;
}

export function formatDoctor(checks) {
  const lines = checks.map((c) => `${c.ok ? '  ok ' : ' FAIL'}  ${c.name}: ${c.detail}${c.ok ? '' : `\n        fix: ${c.fix}`}`);
  const bad = checks.filter((c) => !c.ok).length;
  lines.push('', bad ? `${bad} problem${bad === 1 ? '' : 's'} found.` : 'Everything checks out.');
  return lines.join('\n');
}
