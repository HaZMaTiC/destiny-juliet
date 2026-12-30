import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerRestoreTools } from '../src/tools/restore-tools.js';
import { buildBackup, writeBackup } from '../src/lib/loadout-backup.js';

const UNSET = 2166136261;
const defs = { weapons: {}, gear: { 500: ['Helm'] }, plugs: { 1: { n: 'Mod A' }, 2: { n: 'Mod B' }, 3: { n: 'Fixed' } }, misc: {}, loadoutNames: {} };

function profile(slotPlugs) {
  return {
    characters: { data: { c1: { classType: 1 } } },
    profileInventory: { data: { items: [{ itemInstanceId: '9', itemHash: 500 }] } },
    characterLoadouts: {
      data: { c1: { loadouts: [{ nameHash: 7, colorHash: 8, iconHash: 9, items: slotPlugs ? [{ itemInstanceId: '9', plugItemHashes: slotPlugs }] : [] }] } },
    },
  };
}

async function setup({ slotNow = [2, UNSET], socketsNow = [2], equipText = 'Equipped 1 of 1 item(s) on hunter.', failInsert = false } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'restore-'));
  const file = path.basename(await writeBackup(buildBackup(profile([1, UNSET]), defs, new Date('2026-01-01T00:00:00Z')), dir));
  const calls = [];
  let handler;
  registerRestoreTools({ tool: (_n, h) => (handler = h) }, {
    defs: { get: async () => defs },
    inventory: { getMembership: async () => ({ membershipType: 2, membershipId: 'm' }), getProfileRaw: async () => profile(slotNow), invalidate() {} },
    sockets: { candidates: async () => new Map([[0, [1, 2]]]) },
    backupDir: dir,
    equip: async (args) => { calls.push(['equip', args.itemIds]); return { content: [{ type: 'text', text: equipText }] }; },
    get: async () => ({ item: { data: { itemHash: 500 } }, sockets: { data: { sockets: socketsNow.map((plugHash) => ({ plugHash })) } } }),
    post: async (url, body) => {
      calls.push([url.split('/').at(-2), body]);
      if (failInsert && url.includes('InsertSocket')) throw new Error('Bungie API error 1676 X: no');
    },
    pause: async () => {},
  });
  const run = async (extra = {}) => (await handler({ file, character: 'hunter', slot: 1, ...extra })).content[0].text;
  return { run, calls, dir };
}

test('restore previews by default and changes nothing', async () => {
  const { run, calls, dir } = await setup();
  const out = await run();
  assert.match(out, /Dry run/);
  assert.match(out, /Mod B -> Mod A/);
  assert.equal(calls.length, 0);
  assert.equal((await fs.readdir(dir)).length, 1);
});

test('restore equips, sets sockets, then saves the slot with its labels', async () => {
  const { run, calls, dir } = await setup();
  assert.match(await run({ dryRun: false }), /Restored hunter slot 1/);
  assert.deepEqual(calls.map((c) => c[0]), ['equip', 'InsertSocketPlugFree', 'SnapshotLoadout']);
  assert.equal(calls[2][1].nameHash, 7);
  assert.equal(calls[2][1].loadoutIndex, 0);
  assert.equal((await fs.readdir(dir)).length, 2);
});

test('restore leaves the slot alone when equipping or a socket fails', async () => {
  for (const opts of [{ equipText: 'Equipped 0 of 1 item(s) on hunter.' }, { failInsert: true }]) {
    const { run, calls } = await setup(opts);
    assert.match(await run({ dryRun: false }), /NOT overwritten/);
    assert.ok(!calls.some((c) => c[0] === 'SnapshotLoadout'));
  }
});

test('a matching slot needs no restore, and an unknown file lists what exists', async () => {
  const { run, calls } = await setup({ slotNow: [1, UNSET] });
  assert.match(await run({ dryRun: false }), /already matches/);
  assert.match(await run({ file: '../x.json' }), /No backup named/);
  assert.equal(calls.length, 0);
});
