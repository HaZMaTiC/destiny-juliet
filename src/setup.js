// Guided first-time setup: Bungie app form values, hidden prompts for the three keys, .env, doctor, sign-in, and registration.
// Secrets are never echoed or logged. Only lengths are reported.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawn } from 'node:child_process';
import { parseEnv } from './env.js';

export const APP_URL = 'https://www.bungie.net/en/Application';
export const KEYS = ['BUNGIE_API_KEY', 'BUNGIE_CLIENT_ID', 'BUNGIE_CLIENT_SECRET'];
const LABELS = { BUNGIE_API_KEY: 'API Key', BUNGIE_CLIENT_ID: 'OAuth client_id', BUNGIE_CLIENT_SECRET: 'OAuth client_secret' };

export const FORM_VALUES = [
  ['Application name', 'anything, for example JULIET'],
  ['Application Status', 'Private (only means unlisted; it works the same)'],
  ['Website', 'any valid https link, for example https://github.com/HaZMaTiC/destiny-juliet'],
  ['OAuth Client Type', 'Confidential'],
  ['Redirect URL', 'https://localhost:7777/callback (exactly)'],
  ['Scope', 'reading your Destiny 2 information, and moving or equipping Destiny gear (wording may differ slightly)'],
  ['Origin Header', 'leave empty'],
];

// Checks that block setup when they fail. The sign-in and registration checks are expected to fail until later steps.
const BLOCKING = new Set([
  'Node 18 or newer',
  'Runtime folder is writable',
  'Runtime folder is outside iCloud',
  '.env file found',
  'BUNGIE_API_KEY looks valid',
  'OAuth client id and secret present',
  'Bungie accepts the API key',
  'Bungie reachable',
]);

/** Trims a pasted value, drops matching quotes, and drops a pasted `KEY=` prefix. */
export function cleanValue(raw) {
  let v = String(raw ?? '').replace(/\u001b\[20[01]~/g, '').trim();
  v = v.replace(/^(?:export\s+)?[A-Z_]+=/, '');
  if (v.length > 1 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0])) v = v.slice(1, -1);
  return v.trim();
}

/** Returns null when the value looks right, else a plain-language problem. Never includes the value. */
export function checkValue(key, v) {
  if (!v) return 'Nothing was entered.';
  if (/\s/.test(v)) return 'It contains a space. Copy it again without any spaces.';
  if (key === 'BUNGIE_API_KEY' && !/^[a-f0-9]{32}$/i.test(v)) return `An API key is 32 letters and digits (0 to 9, a to f). This has ${v.length} characters.`;
  if (key === 'BUNGIE_CLIENT_ID' && !/^\d{3,}$/.test(v)) return 'The OAuth client_id is a number. Copy the client_id, not the API key.';
  if (key === 'BUNGIE_CLIENT_SECRET' && v.length < 16) return `The client_secret is longer than this (${v.length} characters). Copy all of it.`;
  return null;
}

/** Sets or replaces KEY=value lines in .env text and keeps every other line. */
export function mergeEnv(text, values) {
  const lines = text ? text.replace(/\r\n/g, '\n').split('\n') : [];
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const seen = new Set();
  const out = lines.map((line) => {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m && Object.hasOwn(values, m[1])) { seen.add(m[1]); return `${m[1]}=${values[m[1]]}`; }
    return line;
  });
  for (const [k, v] of Object.entries(values)) if (!seen.has(k)) out.push(`${k}=${v}`);
  return out.join('\n') + '\n';
}

export function writeEnvFile(file, values) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { /* new file */ }
  fs.writeFileSync(file, mergeEnv(text, values), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

/** Reads one line without echoing it. On a real terminal it uses raw mode; otherwise it reads a line normally. */
export function promptHidden(question, { input = process.stdin, output = process.stdout } = {}) {
  if (!(input.isTTY && typeof input.setRawMode === 'function')) {
    const rl = readline.createInterface({ input, output, terminal: false });
    return rl.question(question).finally(() => rl.close());
  }
  return new Promise((resolve, reject) => {
    output.write(question);
    let buf = '';
    const wasRaw = Boolean(input.isRaw);
    input.setRawMode(true);
    input.setEncoding('utf8');
    input.resume();
    const finish = (fn, v) => { input.off('data', onData); input.setRawMode(wasRaw); input.pause(); output.write('\n'); fn(v); };
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n') return finish(resolve, buf);
        if (ch === '\u0003') return finish(reject, new Error('Cancelled.'));
        if (ch === '\u007f' || ch === '\b') buf = buf.slice(0, -1);
        else if (ch >= ' ') buf += ch;
      }
    };
    input.on('data', onData);
  });
}

export async function askLine(question, { input = process.stdin, output = process.stdout } = {}) {
  const rl = readline.createInterface({ input, output });
  try { return await rl.question(question); } finally { rl.close(); }
}

export function openUrl(url) {
  if (process.platform !== 'darwin') return;
  const p = spawn('open', [url], { detached: true, stdio: 'ignore' });
  p.on('error', () => undefined);
  p.unref();
}

/**
 * Runs the guided setup. All side effects come in through `deps` so tests can drive it:
 *   doctor() -> checks, formatDoctor(checks) -> text, signIn(), register(), ask(q), askHidden(q), open(url).
 * Returns an exit code.
 */
export async function runSetup({ home, replace = false, out = (s) => process.stdout.write(s + '\n'), deps }) {
  const { doctor, formatDoctor, signIn, register, ask, askHidden, open } = deps;
  const envFile = path.join(home, '.env');

  out('J.U.L.I.E.T. setup\n');
  out(`Your keys and sign-in will be saved in ${home} (outside Git). This takes about ten minutes.`);
  out('You can stop at any time and run this command again. It keeps what is already done.\n');

  let existing = {};
  try { existing = parseEnv(fs.readFileSync(envFile, 'utf8')); } catch { /* none yet */ }
  const have = (k) => !replace && existing[k] && !checkValue(k, existing[k]);
  const missing = KEYS.filter((k) => !have(k));

  if (missing.length) {
    out('Step 1 of 4: create your Bungie application\n');
    out(`Open ${APP_URL}, sign in, choose to create a new application, and fill in:`);
    for (const [name, value] of FORM_VALUES) out(`  ${name}: ${value}`);
    out('Then save it and open its page. You will copy three values from it: the API Key, the OAuth client_id, and the OAuth client_secret.\n');
    open(APP_URL);
    await ask('Press Return when your application is saved and its page is open: ');

    out('\nStep 2 of 4: save your keys\n');
    out('Paste each value and press Return. Nothing you paste is shown on screen, and nothing is sent anywhere except Bungie.\n');
    const values = {};
    for (const key of missing) {
      for (let attempt = 1; ; attempt++) {
        const v = cleanValue(await askHidden(`${LABELS[key]}: `));
        const problem = checkValue(key, v);
        if (!problem) { values[key] = v; out(`  ${LABELS[key]} looks right (${v.length} characters).`); break; }
        out(`  ${problem}`);
        if (attempt >= 3) { out('\nStopping here. Nothing was saved. Run setup again when you have the value.'); return 1; }
      }
    }
    writeEnvFile(envFile, values);
    out(`\nSaved to ${envFile} (readable only by you).\n`);
  } else {
    out(`Step 1 and 2 of 4: keys already saved in ${envFile}. Use --replace to enter them again.\n`);
  }

  out('Step 3 of 4: checking the setup\n');
  let checks = await doctor();
  out(formatDoctor(checks));
  const blocked = checks.filter((c) => !c.ok && BLOCKING.has(c.name));
  if (blocked.length) {
    out('\nFix the items marked FAIL above, then run setup again.');
    return 1;
  }

  const signedIn = checks.find((c) => c.name === 'Signed in to Bungie')?.ok && checks.find((c) => c.name === 'Sign-in not close to expiring')?.ok !== false;
  out('\nStep 4 of 4: sign in and connect to Claude\n');
  if (signedIn) out('Already signed in to Bungie. Skipping sign-in.\n');
  else await signIn();

  const r = await register();
  out(`\n${r.action}: JULIET in Claude's config.${r.backup ? ` Backup of the previous config: ${r.backup}` : ''}`);

  checks = await doctor();
  out('\nFinal check:\n');
  out(formatDoctor(checks));
  if (checks.some((c) => !c.ok)) { out('\nFix the items marked FAIL above, then run setup again.'); return 1; }

  out('\nAlmost done. Fully quit Claude with Cmd+Q (closing the window is not enough) and reopen it.');
  out('In a new chat, ask: "Use JULIET to show which Bungie account I am signed in as."');
  return 0;
}
