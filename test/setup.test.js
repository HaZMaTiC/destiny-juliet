import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerServer, unregisterServer, buildEntry, findEntry, defaultConfigPath } from '../src/claude-config.js';
import { runDoctor, formatDoctor, ENTRY_FILE } from '../src/doctor.js';
import { main } from '../src/cli.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'juliet-cfg-'));
const entry = (home) => buildEntry({ nodePath: '/usr/bin/node', entryFile: '/code/src/index.js', home });

test('register adds JULIET, keeps every other setting, and backs up first', () => {
  const dir = tmp(); const file = path.join(dir, 'claude_desktop_config.json');
  const original = { theme: 'dark', mcpServers: { Other: { command: '/bin/sh', args: ['-c', 'x'] } } };
  fs.writeFileSync(file, JSON.stringify(original));
  const r = registerServer({ file, entry: entry('/h') });
  assert.equal(r.action, 'added');
  const now = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(now.mcpServers.Other, original.mcpServers.Other);
  assert.equal(now.theme, 'dark');
  assert.deepEqual(now.mcpServers.JULIET, { command: '/usr/bin/node', args: ['/code/src/index.js'], env: { JULIET_HOME: '/h' } });
  assert.deepEqual(JSON.parse(fs.readFileSync(r.backup, 'utf8')), original);
});

test('register is idempotent, updates a changed entry, and supports dry runs', () => {
  const file = path.join(tmp(), 'c.json');
  assert.equal(registerServer({ file, entry: entry('/h') }).action, 'added');
  assert.equal(registerServer({ file, entry: entry('/h') }).action, 'unchanged');
  assert.equal(registerServer({ file, entry: entry('/h2'), dryRun: true }).action, 'updated');
  assert.equal(findEntry(file).env.JULIET_HOME, '/h', 'dry run changed nothing');
  assert.equal(registerServer({ file, entry: entry('/h2') }).action, 'updated');
  assert.equal(findEntry(file).env.JULIET_HOME, '/h2');
});

test('a config that is not valid JSON is never modified', () => {
  const file = path.join(tmp(), 'c.json'); fs.writeFileSync(file, '{ not json');
  assert.throws(() => registerServer({ file, entry: entry('/h') }), /not valid JSON.*Nothing was changed/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ not json');
});

test('unregister removes only JULIET', () => {
  const file = path.join(tmp(), 'c.json'); fs.writeFileSync(file, JSON.stringify({ mcpServers: { A: { command: 'a' } } }));
  registerServer({ file, entry: entry('/h') });
  assert.equal(unregisterServer({ file }).action, 'removed');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers, { A: { command: 'a' } });
  assert.equal(unregisterServer({ file }).action, 'absent');
});

test('default config path follows each platform', () => {
  assert.match(defaultConfigPath('darwin'), /Library\/Application Support\/Claude\/claude_desktop_config\.json$/);
  assert.match(defaultConfigPath('win32', { APPDATA: 'C:\\A' }), /Claude/);
});

test('doctor reports problems with fixes and passes on a good setup, without printing secrets', async () => {
  const home = tmp(); const cfg = path.join(tmp(), 'c.json');
  let checks = await runDoctor({ home, configFile: cfg, offline: true });
  const text = formatDoctor(checks);
  assert.match(text, /FAIL\s+\.env file found/); assert.match(text, /problems? found/);
  const key = 'abcdef0123456789abcdef0123456789';
  fs.writeFileSync(path.join(home, '.env'), `BUNGIE_API_KEY=${key}\nBUNGIE_CLIENT_ID=1\nBUNGIE_CLIENT_SECRET=topsecretvalue\n`, { mode: 0o600 });
  fs.writeFileSync(path.join(home, 'tokens.json'), JSON.stringify({ refresh_expires_at: Date.now() + 60 * 86400000 }));
  registerServer({ file: cfg, entry: buildEntry({ entryFile: ENTRY_FILE, home }) });
  checks = await runDoctor({ home, configFile: cfg, offline: true });
  const good = formatDoctor(checks);
  assert.match(good, /Everything checks out\./);
  assert.ok(!good.includes(key) && !good.includes('topsecretvalue'));
});

test('doctor flags a runtime folder inside iCloud and a world-readable .env', async () => {
  const home = path.join(tmp(), 'Mobile Documents', 'com~apple~CloudDocs'); fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, '.env'), 'BUNGIE_API_KEY=abcdef0123456789abcdef0123456789\n', { mode: 0o644 });
  const t = formatDoctor(await runDoctor({ home, configFile: path.join(tmp(), 'c.json'), offline: true }));
  assert.match(t, /FAIL\s+Runtime folder is outside iCloud/); assert.match(t, /FAIL\s+\.env is private to you/);
});

test('cli: register --dry-run changes nothing, unknown command fails, help lists commands', async () => {
  const file = path.join(tmp(), 'c.json'); const out = []; const errs = [];
  const io = { out: (s) => out.push(s), err: (s) => errs.push(s) };
  assert.equal(await main(['register', '--dry-run', '--config', file, '--home', '/h'], io), 0);
  assert.ok(!fs.existsSync(file)); assert.match(out.join('\n'), /\[dry run\] added: JULIET/);
  assert.equal(await main(['bogus'], io), 1); assert.match(errs.join('\n'), /Unknown command/);
  assert.equal(await main([], io), 1); assert.match(out.join('\n'), /doctor/);
});

import { loadConfig, CODE_ROOT } from '../src/config.js';
test('exports default to the shared folder, and honor JULIET_EXPORT_DIR', () => {
  const base = { JULIET_HOME: '/tmp/juliet-cfg-test', BUNGIE_API_KEY: 'a'.repeat(32) };
  assert.equal(loadConfig({ ...base, JULIET_SHARED: '/shared' }).exportDir, path.join('/shared', 'exports'));
  assert.ok(!loadConfig({ ...base }).exportDir.startsWith(CODE_ROOT));
  assert.equal(loadConfig({ ...base, JULIET_EXPORT_DIR: '/new/place' }).exportDir, '/new/place');
});

test('the default home is the per-user data folder for each system', async () => {
  const { defaultHome } = await import('../src/config.js');
  assert.match(defaultHome({}, 'darwin'), /Library\/Application Support\/JULIET$/);
  assert.match(defaultHome({}, 'linux'), /\.local\/share\/juliet$/);
});
