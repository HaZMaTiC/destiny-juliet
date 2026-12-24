import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { cleanValue, checkValue, mergeEnv, writeEnvFile, promptHidden, runSetup, APP_URL } from '../src/setup.js';

const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const ID = '123456';
const SECRET = 'S3cretValue-abcdefghijklmnopqrstuvwxyz0123456789';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'juliet-setup-'));

test('cleanValue trims, strips quotes, a pasted KEY= prefix, and bracketed-paste markers', () => {
  assert.equal(cleanValue('  abc  '), 'abc');
  assert.equal(cleanValue('"abc"'), 'abc');
  assert.equal(cleanValue("BUNGIE_API_KEY='abc'"), 'abc');
  assert.equal(cleanValue('\u001b[200~abc\u001b[201~'), 'abc');
});

test('checkValue flags bad values without echoing them', () => {
  assert.equal(checkValue('BUNGIE_API_KEY', KEY), null);
  assert.equal(checkValue('BUNGIE_CLIENT_ID', ID), null);
  assert.equal(checkValue('BUNGIE_CLIENT_SECRET', SECRET), null);
  for (const [k, v] of [['BUNGIE_API_KEY', KEY.slice(1)], ['BUNGIE_API_KEY', `${KEY} `.replace(/^/, 'x ')], ['BUNGIE_CLIENT_ID', KEY], ['BUNGIE_CLIENT_SECRET', 'short'], ['BUNGIE_API_KEY', '']]) {
    const p = checkValue(k, v);
    assert.ok(p, `${k} ${v}`);
    if (v) assert.ok(!p.includes(v), 'message must not contain the value');
  }
});

test('mergeEnv replaces and appends keys and keeps every other line', () => {
  const merged = mergeEnv('# note\nBUNGIE_API_KEY=old\nRAIDHUB_API_KEY=keep\n', { BUNGIE_API_KEY: 'new', BUNGIE_CLIENT_ID: '9' });
  assert.equal(merged, '# note\nBUNGIE_API_KEY=new\nRAIDHUB_API_KEY=keep\nBUNGIE_CLIENT_ID=9\n');
  assert.equal(mergeEnv('', { A: '1' }), 'A=1\n');
});

test('writeEnvFile creates the folder privately and the file as mode 600', () => {
  const home = path.join(tmp(), 'runtime');
  writeEnvFile(path.join(home, '.env'), { BUNGIE_API_KEY: KEY });
  assert.equal(fs.statSync(path.join(home, '.env')).mode & 0o777, 0o600);
  assert.equal(fs.statSync(home).mode & 0o077, 0);
});

function fakeTty() {
  const input = new PassThrough();
  input.isTTY = true;
  input.isRaw = false;
  input.setRawMode = (on) => { input.isRaw = on; };
  const output = new PassThrough();
  let written = '';
  output.on('data', (d) => { written += d; });
  return { input, output, written: () => written };
}

test('promptHidden on a terminal never echoes what is typed, and handles backspace', async () => {
  const t = fakeTty();
  const p = promptHidden('Secret: ', t);
  t.input.write('abcX\u007fdef\r');
  assert.equal(await p, 'abcdef');
  assert.ok(t.written().includes('Secret: '));
  assert.ok(!t.written().includes('abcdef'));
  assert.equal(t.input.isRaw, false);
});

test('promptHidden rejects on Ctrl-C and restores the terminal', async () => {
  const t = fakeTty();
  const p = promptHidden('Secret: ', t);
  t.input.write('ab\u0003');
  await assert.rejects(p, /Cancelled/);
  assert.equal(t.input.isRaw, false);
});

test('promptHidden without a terminal reads one plain line', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const p = promptHidden('Secret: ', { input, output });
  input.write('plain-value\n');
  assert.equal(await p, 'plain-value');
});

// A fake world for runSetup: doctor reflects what is on disk and in the fake state.
function world({ home, answers = [], signedIn = false, registered = false, keyAccepted = true }) {
  const state = { signedIn, registered, calls: [], output: [], asked: 0 };
  const envFile = path.join(home, '.env');
  const deps = {
    open: (u) => state.calls.push(['open', u]),
    ask: async () => { state.calls.push(['ask']); return ''; },
    askHidden: async (q) => { state.asked++; state.calls.push(['askHidden', q]); return answers.shift() ?? ''; },
    doctor: async () => {
      const env = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
      return [
        { ok: true, name: 'Node 18 or newer', detail: 'x', fix: '' },
        { ok: env.length > 0, name: '.env file found', detail: envFile, fix: 'create it' },
        { ok: env.includes(`BUNGIE_API_KEY=${KEY}`), name: 'BUNGIE_API_KEY looks valid', detail: 'x', fix: 'fix' },
        { ok: env.includes('BUNGIE_CLIENT_ID=') && env.includes('BUNGIE_CLIENT_SECRET='), name: 'OAuth client id and secret present', detail: 'x', fix: 'fix' },
        { ok: keyAccepted, name: 'Bungie accepts the API key', detail: 'x', fix: 'check the key' },
        { ok: state.signedIn, name: 'Signed in to Bungie', detail: 'x', fix: 'auth' },
        { ok: state.registered, name: 'Registered in Claude config', detail: 'x', fix: 'register' },
      ];
    },
    formatDoctor: (checks) => checks.map((c) => `${c.ok ? 'ok' : 'FAIL'} ${c.name}`).join('\n'),
    signIn: async () => { state.calls.push(['signIn']); state.signedIn = true; },
    register: async () => { state.calls.push(['register']); state.registered = true; return { action: 'added', backup: '/tmp/backup.json' }; },
  };
  return { state, deps, out: (s) => state.output.push(s) };
}

test('runSetup: full first run writes a private .env, signs in, registers, and never prints secrets', async () => {
  const home = path.join(tmp(), 'runtime');
  const w = world({ home, answers: [KEY, ID, SECRET] });
  const code = await runSetup({ home, out: w.out, deps: w.deps });
  assert.equal(code, 0);
  const env = fs.readFileSync(path.join(home, '.env'), 'utf8');
  assert.equal(env, `BUNGIE_API_KEY=${KEY}\nBUNGIE_CLIENT_ID=${ID}\nBUNGIE_CLIENT_SECRET=${SECRET}\n`);
  assert.equal(fs.statSync(path.join(home, '.env')).mode & 0o777, 0o600);
  const names = w.state.calls.map((c) => c[0]);
  assert.deepEqual(names, ['open', 'ask', 'askHidden', 'askHidden', 'askHidden', 'signIn', 'register']);
  assert.deepEqual(w.state.calls[0], ['open', APP_URL]);
  const text = w.state.output.join('\n');
  for (const secret of [KEY, ID, SECRET]) assert.ok(!text.includes(secret), 'output must not contain a secret');
  assert.ok(text.includes('Cmd+Q'));
});

test('runSetup: re-prompts a bad value and accepts the corrected one', async () => {
  const home = path.join(tmp(), 'runtime');
  const w = world({ home, answers: [`${KEY} extra`, KEY, ID, SECRET] });
  assert.equal(await runSetup({ home, out: w.out, deps: w.deps }), 0);
  assert.equal(w.state.asked, 4);
});

test('runSetup: three bad attempts stop without saving anything', async () => {
  const home = path.join(tmp(), 'runtime');
  const w = world({ home, answers: ['bad', 'bad', 'bad'] });
  assert.equal(await runSetup({ home, out: w.out, deps: w.deps }), 1);
  assert.equal(fs.existsSync(path.join(home, '.env')), false);
});

test('runSetup: keeps valid saved keys, skips sign-in and registration prompts when already done', async () => {
  const home = path.join(tmp(), 'runtime');
  writeEnvFile(path.join(home, '.env'), { BUNGIE_API_KEY: KEY, BUNGIE_CLIENT_ID: ID, BUNGIE_CLIENT_SECRET: SECRET });
  const w = world({ home, signedIn: true });
  assert.equal(await runSetup({ home, out: w.out, deps: w.deps }), 0);
  assert.equal(w.state.asked, 0);
  assert.ok(!w.state.calls.some((c) => c[0] === 'signIn'));
  assert.ok(!w.state.calls.some((c) => c[0] === 'open'));
});

test('runSetup --replace asks for the keys again', async () => {
  const home = path.join(tmp(), 'runtime');
  writeEnvFile(path.join(home, '.env'), { BUNGIE_API_KEY: KEY, BUNGIE_CLIENT_ID: ID, BUNGIE_CLIENT_SECRET: SECRET });
  const newKey = 'f'.repeat(32);
  const w = world({ home, answers: [newKey, '654321', 'Another-secret-value-0123456789abcdef'], signedIn: true });
  // doctor in the fake looks for the original key, so only check the prompts and the saved file.
  await runSetup({ home, replace: true, out: w.out, deps: w.deps });
  assert.equal(w.state.asked, 3);
  assert.ok(fs.readFileSync(path.join(home, '.env'), 'utf8').includes(`BUNGIE_API_KEY=${newKey}`));
});

test('runSetup: a rejected API key stops before sign-in', async () => {
  const home = path.join(tmp(), 'runtime');
  const w = world({ home, answers: [KEY, ID, SECRET], keyAccepted: false });
  assert.equal(await runSetup({ home, out: w.out, deps: w.deps }), 1);
  assert.ok(!w.state.calls.some((c) => c[0] === 'signIn' || c[0] === 'register'));
});

test('runSetup: an unreachable Bungie stops before sign-in', async () => {
  const home = path.join(tmp(), 'runtime');
  const w = world({ home, answers: [KEY, ID, SECRET] });
  const real = w.deps.doctor;
  w.deps.doctor = async () => (await real()).map((c) => (c.name === 'Bungie accepts the API key' ? { ok: false, name: 'Bungie reachable', detail: 'fetch failed', fix: 'check your connection' } : c));
  assert.equal(await runSetup({ home, out: w.out, deps: w.deps }), 1);
  assert.ok(!w.state.calls.some((c) => c[0] === 'signIn'));
});
