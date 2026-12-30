/**
 * Full backup of the in-game loadout slots: exact item ids and every plug hash, so that a slot
 * can be rebuilt later. Names are included for reading; the hashes and ids are what count.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { buildLoadouts } from './inventory.js';

export const BACKUP_COMPONENTS = [102, 200, 201, 205, 206];

export function buildBackup(profile, defs, now = new Date()) {
  const hashById = new Map();
  for (const list of [
    profile.profileInventory?.data?.items ?? [],
    ...Object.values(profile.characterInventories?.data ?? {}).map((c) => c.items),
    ...Object.values(profile.characterEquipment?.data ?? {}).map((c) => c.items),
  ]) {
    for (const it of list) if (it.itemInstanceId) hashById.set(it.itemInstanceId, it.itemHash);
  }
  const loadouts = buildLoadouts(profile, defs)
    .filter((l) => !l.empty)
    .map((l) => {
      const raw = profile.characterLoadouts.data[l.characterId].loadouts[l.index].items.filter(
        (i) => i.itemInstanceId && i.itemInstanceId !== '0',
      );
      return {
        character: l.className.toLowerCase(),
        characterId: l.characterId,
        slot: l.index + 1,
        name: l.name,
        nameHash: l.nameHash,
        colorHash: l.colorHash,
        iconHash: l.iconHash,
        items: l.items.map((item, n) => ({
          itemId: item.itemId,
          itemHash: hashById.get(item.itemId) ?? null,
          name: item.name,
          type: item.type,
          plugItemHashes: raw[n].plugItemHashes ?? [],
          plugs: item.plugs,
        })),
      };
    });
  return { version: 1, createdAt: now.toISOString(), loadouts };
}

/** Writes a new time-stamped file. Never replaces an earlier backup. */
export async function writeBackup(backup, dir) {
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `loadouts-${backup.createdAt.replace(/[:.]/g, '-')}.json`);
  await fs.writeFile(file, JSON.stringify(backup, null, 2), { flag: 'wx' });
  return file;
}
