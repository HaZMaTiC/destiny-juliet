import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BungieOAuth, NotSignedInError } from '../src/auth/oauth.js';
import { parsePasted } from '../src/auth/signin.js';
import { registerAuthTools } from '../src/tools/auth-tools.js';
import { McpServer } from '../src/mcp/server.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'juliet-auth-'));
const tokenResponse = (extra = {}) => new globalThis.Response(JSON.stringify({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600, refresh_expires_in: 7776000, membership_id: '1000001', ...extra }), { status: 200 });
async function withFetch(fn, body) { const real = globalThis.fetch; const calls = []; globalThis.fetch = async (u, i) => { calls.push({ u: String(u), i }); return fn(calls.length, u, i); }; try { return await body(calls); } finally { globalThis.fetch = real; } }
const mk = (dir = tmp()) => new BungieOAuth({ clientId: '1', clientSecret: 's', tokenFile: path.join(dir, 'tokens.json') });

test('exchanging a code stores tokens privately and uses Basic auth', async () => {
  const o = mk();
  await withFetch(() => tokenResponse(), async (calls) => {
    const t = await o.exchangeCode('CODE');
    assert.equal(t.membership_id, '1000001');
    assert.equal(calls[0].i.headers.Authorization, 'Basic ' + Buffer.from('1:s').toString('base64'));
    assert.match(calls[0].i.body, /grant_type=authorization_code&code=CODE/);
  });
  assert.equal(fs.statSync(o.tokenFile).mode & 0o777, 0o600);
});

test('a fresh access token is reused, and a near-expired one is refreshed and saved', async () => {
  const o = mk();
  await withFetch(() => tokenResponse(), async (calls) => {
    await o.exchangeCode('C');
    assert.equal(await o.getAccessToken(), 'AT');
    assert.equal(calls.length, 1, 'no refresh needed');
    const t = JSON.parse(fs.readFileSync(o.tokenFile, 'utf8'));
    t.access_expires_at = Date.now() + 60_000;
    fs.writeFileSync(o.tokenFile, JSON.stringify(t));
    o.cache = null;
    const calls2 = calls.length;
    await o.getAccessToken();
    assert.equal(calls.length, calls2 + 1);
    assert.match(calls.at(-1).i.body, /grant_type=refresh_token&refresh_token=RT/);
  });
});

test('not signed in and expired sign-in raise NotSignedInError with the JULIET command', async () => {
  const o = mk();
  await assert.rejects(o.getAccessToken(), (e) => e instanceof NotSignedInError && /node src\/cli\.js auth/.test(e.message));
  fs.writeFileSync(o.tokenFile, JSON.stringify({ access_token: 'a', refresh_token: 'r', access_expires_at: 1, refresh_expires_at: 2, membership_id: '1' }));
  await assert.rejects(o.refresh(), /expired/);
});

test('a missing refresh token gives the Confidential-client hint', async () => {
  await withFetch(() => new globalThis.Response(JSON.stringify({ access_token: 'a', expires_in: 3600 }), { status: 200 }), async () => {
    await assert.rejects(mk().exchangeCode('C'), /Confidential/);
  });
});

test('a token file path is required, never defaulted', () => assert.throws(() => new BungieOAuth({ clientId: '1', clientSecret: 's' }), /tokenFile/));

test('parsePasted accepts a full address, a query string, or a bare code', () => {
  assert.deepEqual(parsePasted('https://localhost:7777/callback?code=abc123XYZ&state=s1'), { code: 'abc123XYZ', state: 's1' });
  assert.deepEqual(parsePasted('  "https://localhost:7777/callback?code=abc123XYZ&state=s1" '), { code: 'abc123XYZ', state: 's1' });
  assert.deepEqual(parsePasted('code=abc123XYZ&state=s1'), { code: 'abc123XYZ', state: 's1' });
  assert.deepEqual(parsePasted('abc123XYZdef'), { code: 'abc123XYZdef' });
  assert.throws(() => parsePasted(''), /Nothing was pasted/);
  assert.throws(() => parsePasted('https://localhost:7777/callback?state=s1'), /no code/);
  assert.throws(() => parsePasted('https://localhost:7777/callback?error=access_denied'), /access_denied/);
  assert.throws(() => parsePasted('hello world'), /does not look like/);
});

test('auth_status reports signed in and not signed in', async () => {
  const o = mk(); const s = new McpServer({ name: 't', version: '1', toolSchemas: { auth_status: { description: '', inputSchema: { type: 'object' } }, get_my_account: { description: '', inputSchema: { type: 'object' } } }, prompts: [], log: console });
  registerAuthTools(s, o, 'k');
  let r = await s.callTool('auth_status', {});
  assert.match(r.content[0].text, /^Not signed in to Bungie \(or the sign-in has expired\)\.\nRun `node src\/cli\.js auth`/);
  await withFetch(() => tokenResponse(), () => o.exchangeCode('C'));
  r = await s.callTool('auth_status', {});
  assert.match(r.content[0].text, /^Signed in to Bungie\.\n- Bungie\.net member id: 1000001\n- Access token expires: .* \(refreshed automatically\)\n- Sign-in expires: /);
});

test('get_my_account formats memberships and marks the cross-save primary', async () => {
  const o = mk(); const s = new McpServer({ name: 't', version: '1', toolSchemas: { auth_status: { description: '', inputSchema: { type: 'object' } }, get_my_account: { description: '', inputSchema: { type: 'object' } } }, prompts: [], log: console });
  registerAuthTools(s, o, 'k');
  await withFetch(() => tokenResponse(), () => o.exchangeCode('C'));
  const data = { primaryMembershipId: '2', bungieNetUser: { membershipId: '1000001' }, destinyMemberships: [{ membershipType: 1, membershipId: '1', displayName: 'X', bungieGlobalDisplayName: 'Player', bungieGlobalDisplayNameCode: 1234 }, { membershipType: 2, membershipId: '2', displayName: 'Y' }] };
  await withFetch(() => new globalThis.Response(JSON.stringify({ ErrorCode: 1, Response: data }), { status: 200 }), async () => {
    const r = await s.callTool('get_my_account', {});
    assert.equal(r.content[0].text, ['# Player#1234', 'Bungie.net member id: 1000001', '', '## Destiny memberships', '- Xbox (type 1): 1, platform name "X"', '- PlayStation (type 2): 2, platform name "Y" ⚡ CROSS-SAVE PRIMARY (use this one)'].join('\n'));
  });
});
