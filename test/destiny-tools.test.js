import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { McpServer } from '../src/mcp/server.js';
import { registerAllTools } from '../src/tools/index.js';

const readJson = (f) => JSON.parse(fs.readFileSync(new URL(`../src/schemas/${f}`, import.meta.url), 'utf8'));
const silent = { debug() {}, info() {}, warn() {}, error() {} };
const GROUP = ['search_player', 'find_players', 'get_profile', 'get_character', 'get_activity_history', 'get_activity_stats', 'get_pgcr', 'get_manifest',
  'get_item_definition', 'get_historical_stats', 'search_items', 'get_item_image', 'get_item_details', 'get_plug_set', 'get_activity_definition', 'search_clan_members'];

function make({ bungie = {}, manifest } = {}) {
  const server = new McpServer({ name: 'juliet', version: 't', toolSchemas: { ...readJson('tools.json'), ...readJson('extensions.json') }, prompts: readJson('prompts.json').prompts, log: silent });
  registerAllTools(server, { bungie, manifest });
  const call = async (name, args) => (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result;
  return { server, call };
}

test('all 16 Bungie read tools register', () => {
  const { server } = make({ manifest: { ensureReady: async () => {} } });
  const names = server.listTools().map((t) => t.name);
  for (const n of GROUP) assert.ok(names.includes(n), `${n} missing`);
});

test('search_player formats a hit exactly like the frozen contract', async () => {
  const bungie = { searchPlayerByExactName: async (n, c) => (n === 'Guardian' && c === 1234 ? [{ membershipType: 2, membershipId: '42' }] : []) };
  const { call } = make({ bungie, manifest: { ensureReady: async () => {} } });
  const r = await call('search_player', { bungieName: 'Guardian#1234' });
  assert.equal(r.content[0].text, 'Found player Guardian#1234:\n- PlayStation: 42');
  const bad = await call('search_player', { bungieName: 'nocode' });
  assert.equal(bad.isError, true);
});

test('manifest tools wait for the manifest, others do not', async () => {
  let ready = false;
  const manifest = { ensureReady: async () => { await new Promise((r) => setTimeout(r, 30)); ready = true; }, searchItems: () => { assert.ok(ready, 'ran before manifest ready'); return []; } };
  const { call } = make({ manifest });
  const r = await call('search_items', { searchTerm: 'zzz' });
  assert.ok(!r.isError, JSON.stringify(r));
  assert.equal(ready, true);
});

test('manifest failure gives a clear error for manifest tools only', async () => {
  const manifest = { ensureReady: async () => { throw new Error('offline'); }, searchItems: () => [] };
  const bungie = { searchPlayerByExactName: async () => [] };
  const { call } = make({ bungie, manifest });
  const r = await call('search_items', { searchTerm: 'x' });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /manifest is not available yet: offline/);
  const ok = await call('search_player', { bungieName: 'A#1' });
  assert.equal(ok.content[0].text, 'No player found with Bungie Name: A#1');
});

test('validation still comes from the frozen schema', async () => {
  const { call } = make({ manifest: { ensureReady: async () => {} } });
  const r = await call('search_player', {});
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /Input validation error/);
});

test('gear, account, and reference reads register', () => {
  const server = new McpServer({ name: 'juliet', version: 't', toolSchemas: { ...readJson('tools.json'), ...readJson('extensions.json') }, prompts: readJson('prompts.json').prompts, log: silent });
  const oauth = { getAccessToken: async () => 't', status: async () => ({}) };
  const config = { BUNGIE_API_KEY: 'a'.repeat(32), home: '/tmp/juliet-test-home', exportDir: '/tmp/juliet-test-home/exports' };
  registerAllTools(server, { bungie: {}, manifest: { ensureReady: async () => {} }, oauth, config });
  const names = new Set(server.listTools().map((t) => t.name));
  for (const n of ['get_equipped', 'get_armor', 'get_weapons', 'get_loadouts', 'inventory_fingerprint', 'get_armor_sets', 'list_artifacts', 'get_mods',
    'get_subclass_options', 'get_champion_weapons', 'get_weapon_reference', 'check_wishlist', 'get_vendors', 'get_currencies', 'export_armor']) assert.ok(names.has(n), `${n} missing`);
  for (const n of ['get_clarity', 'get_news', 'get_dim', 'list_leaderboards', 'get_leaderboard', 'raidhub_public_leaderboard', 'get_leaderboard_stats']) assert.ok(names.has(n), `${n} missing`);
  const ext = Object.keys(readJson('extensions.json'));
  for (const n of ext) assert.ok(names.has(n), `extension ${n} missing`);
  assert.equal(names.size, 65 + ext.length);
});

test('write tools register, and can still be held back by name', () => {
  const mk = (held) => {
    const server = new McpServer({ name: 'juliet', version: 't', toolSchemas: { ...readJson('tools.json'), ...readJson('extensions.json') }, prompts: readJson('prompts.json').prompts, log: silent });
    const config = { BUNGIE_API_KEY: 'a'.repeat(32), home: '/tmp/juliet-test-home', exportDir: '/tmp/juliet-test-home/exports' };
    registerAllTools(server, { bungie: {}, manifest: { ensureReady: async () => {} }, oauth: { getAccessToken: async () => 't' }, config, held });
    return new Set(server.listTools().map((t) => t.name));
  };
  const WRITES = ['equip_items', 'equip_loadout', 'transfer_items', 'set_sockets', 'set_perks', 'set_lock', 'snapshot_loadout', 'rename_loadout', 'clear_loadout', 'pull_from_postmaster', 'set_dim'];
  const all = mk(undefined);
  for (const n of WRITES) assert.ok(all.has(n), `${n} missing`);
  const held = mk(new Set(['clear_loadout']));
  assert.ok(!held.has('clear_loadout') && held.has('equip_items'));
});
