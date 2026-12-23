// Paste-the-code sign-in. No local web server and no certificate:
//   1. The user opens the Bungie authorize link and approves.
//   2. Bungie redirects to the app's registered redirect URL, which does not load (nothing listens there).
//   3. The user copies the address from the browser bar and pastes it here. It contains ?code=...&state=...
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { spawn } from 'node:child_process';

export const DEFAULT_REDIRECT = 'https://localhost:7777/callback';

export function newState() {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * Accepts the pasted full redirect address, the query string alone, or a bare code.
 * Returns { code, state? }. Throws with a plain message when nothing usable is found.
 */
export function parsePasted(input) {
  const text = String(input ?? '').trim().replace(/^["'<]+|["'>]+$/g, '');
  if (!text) throw new Error('Nothing was pasted.');
  let params;
  try {
    params = new URL(text).searchParams;
  } catch {
    const q = text.includes('?') ? text.slice(text.indexOf('?') + 1) : text;
    if (q.includes('=')) params = new URLSearchParams(q);
  }
  if (params) {
    const err = params.get('error');
    if (err) throw new Error(`Bungie returned an error: ${err}${params.get('error_description') ? ` (${params.get('error_description')})` : ''}.`);
    const code = params.get('code');
    if (!code) throw new Error('That address has no code in it. Copy the full address from the browser bar after approving.');
    return { code, state: params.get('state') ?? undefined };
  }
  if (/^[A-Za-z0-9._~+/=-]{8,}$/.test(text)) return { code: text };
  throw new Error('That does not look like the Bungie redirect address or a code.');
}

function openBrowser(url) {
  if (process.platform !== 'darwin') return;
  const p = spawn('open', [url], { detached: true, stdio: 'ignore' });
  p.on('error', () => undefined);
  p.unref();
}

/** Interactive sign-in. Prompts on the terminal and stores tokens through `oauth`. */
export async function runSignIn(oauth, { redirect = DEFAULT_REDIRECT, input = process.stdin, output = process.stdout, open = true } = {}) {
  const state = newState();
  const url = oauth.authorizeUrl(state);
  output.write('\nJ.U.L.I.E.T. sign-in (paste-the-code)\n\n');
  output.write('1. Open this link, sign in to Bungie, and approve access:\n\n   ' + url + '\n\n');
  if (open) openBrowser(url);
  output.write(`2. After you approve, your browser goes to ${redirect} and shows an error page. That is expected.\n`);
  output.write('   Copy the full address from the browser bar (it contains code= and state=).\n\n');
  const rl = readline.createInterface({ input, output });
  try {
    const answer = await rl.question('3. Paste it here and press Return: ');
    const { code, state: returned } = parsePasted(answer);
    if (returned !== undefined && returned !== state) throw new Error('The state in that address does not match this sign-in. Start again so the link and the paste come from the same run.');
    return await oauth.exchangeCode(code);
  } finally {
    rl.close();
  }
}
