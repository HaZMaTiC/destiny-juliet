import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildBackup, writeBackup } from '../src/lib/loadout-backup.js';

const defs = { loadoutNames: { 7: 'Raid' }, weapons: {}, gear: { 100: ['Mask', 'Helmet'] }, plugs: { 5: { n: 'Super Mod', t: 'Mod' } } };
const profile = {
  characters: { data: { c: { classType: 1 } } },
  profileInventory: { data: { items: [{ itemInstanceId: '11', itemHash: 100 }] } },
  characterLoadouts: {
    data: {
      c: {
        loadouts: [
          { nameHash: 0, colorHash: 0, iconHash: 0, items: [{ itemInstanceId: '0' }] },
          { nameHash: 7, colorHash: 8, iconHash: 9, items: [{ itemInstanceId: '0' }, { itemInstanceId: '11', plugItemHashes: [5, 2166136261] }] },
        ],
      },
    },
  },
};

test('keeps ids, labels, and every plug hash, and skips empty slots', () => {
  const b = buildBackup(profile, defs, new Date('2026-01-02T03:04:05Z'));
  assert.equal(b.loadouts.length, 1);
  const [l] = b.loadouts;
  assert.deepEqual([l.character, l.slot, l.name, l.colorHash, l.iconHash], ['hunter', 2, 'Raid', 8, 9]);
  assert.deepEqual(l.items, [{ itemId: '11', itemHash: 100, name: 'Mask', type: 'Helmet', plugItemHashes: [5, 2166136261], plugs: ['Super Mod'] }]);
});

test('never replaces an earlier backup', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lb-'));
  const b = buildBackup(profile, defs);
  const file = await writeBackup(b, dir);
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).loadouts.length, 1);
  await assert.rejects(writeBackup(b, dir), /EEXIST/);
});
