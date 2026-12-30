/**
 * restore_loadout: puts one saved slot back the way a backup file has it. Previews by default.
 * Applying equips the backed-up items, sets their mods, aspects, and fragments, then saves the
 * slot. A fresh backup is taken first, and the slot is only overwritten if every step worked.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { BACKUP_COMPONENTS, buildBackup, writeBackup } from '../lib/loadout-backup.js';
import { mergePlugSets } from '../lib/sockets.js';
import { describeError, errorResult, itemName, sleep, text } from '../lib/common.js';

/** Plug hash a loadout uses for "this socket is not part of the loadout". */
const UNSET = 2166136261;
/** Bungie limits socket actions to 2 per second per user. */
const SOCKET_GAP_MS = 600;

const isSet = (h) => Boolean(h) && h !== UNSET;

async function readBackup(dir, file) {
  const names = (await fs.readdir(dir).catch(() => [])).filter((n) => /^loadouts-.*\.json$/.test(n)).sort();
  if (!names.includes(file)) {
    throw new Error(`No backup named "${file}". Available: ${names.join(', ') || 'none (run backup_loadouts first)'}`);
  }
  const backup = JSON.parse(await fs.readFile(path.join(dir, file), 'utf8'));
  if (backup.version !== 1) throw new Error(`Unsupported backup version ${backup.version}`);
  return backup;
}

/** How the saved slot differs from the backup, as readable lines. Empty means they match. */
export function slotDifferences(saved, now, d) {
  if (!now) return ['the slot is now empty'];
  const out = [];
  const name = (h) => itemName(d, h);
  for (const want of saved.items) {
    const have = now.items.find((i) => i.itemId === want.itemId);
    if (!have) {
      out.push(`${want.name}: not in the slot`);
      continue;
    }
    want.plugItemHashes.forEach((h, i) => {
      const cur = have.plugItemHashes[i];
      if (isSet(h) && cur !== h) out.push(`${want.name} socket ${i}: ${isSet(cur) ? name(cur) : '(not set)'} -> ${name(h)}`);
    });
  }
  for (const have of now.items) {
    if (!saved.items.some((i) => i.itemId === have.itemId)) out.push(`${have.name}: in the slot now, not in the backup`);
  }
  for (const key of ['nameHash', 'colorHash', 'iconHash']) {
    if (saved[key] !== now[key]) out.push(`${key.replace('Hash', '')} differs`);
  }
  return out;
}

export function registerRestoreTools(server, { inventory, defs, sockets, backupDir, equip, get, post, pause = sleep }) {
  server.tool('restore_loadout', async ({ file, character, slot, dryRun = true }) => {
    try {
      const backup = await readBackup(backupDir, file);
      const saved = backup.loadouts.find((l) => l.character === character && l.slot === slot);
      if (!saved) return text(`That backup has no ${character} slot ${slot}.`, true);

      const [d, m, profile] = await Promise.all([
        defs.get(),
        inventory.getMembership(),
        inventory.getProfileRaw([...BACKUP_COMPONENTS, 305]),
      ]);
      const live = buildBackup(profile, d);
      const now = live.loadouts.find((l) => l.characterId === saved.characterId && l.slot === slot);
      const differences = slotDifferences(saved, now, d);
      const title = `${character} slot ${slot} (${saved.name || 'unnamed'})`;
      if (!differences.length) return text(`${title} already matches ${file}. Nothing to restore.`);

      const owned = new Set();
      for (const list of [
        profile.profileInventory?.data?.items ?? [],
        ...Object.values(profile.characterInventories?.data ?? {}).map((c) => c.items),
        ...Object.values(profile.characterEquipment?.data ?? {}).map((c) => c.items),
      ]) {
        for (const it of list) if (it.itemInstanceId) owned.add(it.itemInstanceId);
      }
      const gone = saved.items.filter((i) => !owned.has(i.itemId));
      if (gone.length) {
        return text(`${title} can't be restored: no longer owned: ${gone.map((i) => i.name).join(', ')}.`, true);
      }

      // Socket changes needed on the items themselves (which may differ from what the slot saved).
      const changes = [];
      const unsettable = [];
      for (const item of saved.items) {
        const r = await get(`/Destiny2/${m.membershipType}/Profile/${m.membershipId}/Item/${item.itemId}/?components=305,307,310`);
        const current = (r.sockets?.data?.sockets ?? []).map((s) => s.plugHash ?? 0);
        const cands = await sockets.candidates(
          r.item?.data?.itemHash ?? item.itemHash,
          r.reusablePlugs?.data?.plugs,
          mergePlugSets(profile, saved.characterId),
        );
        item.plugItemHashes.forEach((h, i) => {
          if (!isSet(h) || current[i] === h) return;
          const line = `${item.name} [${i}]: ${current[i] ? itemName(d, current[i]) : '(empty)'} -> ${itemName(d, h)}`;
          if (cands.get(i)?.includes(h)) changes.push({ item, socketIndex: i, hash: h, line });
          else unsettable.push(line);
        });
      }
      // Removals first, to free armour energy and fragment slots.
      const removal = (c) => Number(/^(empty|default)/i.test(itemName(d, c.hash)));
      changes.sort((a, b) => removal(b) - removal(a));

      const plan = [
        `Slot now vs. ${file}:`,
        ...differences.map((l) => `- ${l}`),
        '',
        `To restore: equip ${saved.items.length} items on ${character} (${saved.items.map((i) => i.name).join(', ')}), ` +
          `make ${changes.length} socket change(s), then overwrite slot ${slot}.`,
        ...changes.map((c) => `- ${c.line}`),
        ...(unsettable.length ? ['', "Can't be set from here (left as is):", ...unsettable.map((l) => `- ${l}`)] : []),
      ];
      if (dryRun !== false) return text([`Dry run for ${title}. Nothing was changed.`, ...plan].join('\n'));

      const safety = await writeBackup(live, backupDir);
      const stop = (why, extra = []) =>
        text(
          [`Stopped: ${why}`, ...extra, `Slot ${slot} was NOT overwritten. Backup taken before this attempt: ${path.basename(safety)}`].join('\n'),
          true,
        );

      const ids = saved.items.map((i) => i.itemId);
      const equipped = await equip({ character, itemIds: ids, dryRun: false });
      const report = equipped.content[0].text;
      const count = /^Equipped (\d+) of (\d+)/.exec(report);
      if (!count || Number(count[1]) !== ids.length) return stop('not every item could be equipped.', [report]);

      let pending = changes;
      let failures = [];
      // A second pass picks up changes that needed another one to happen first (energy, fragment slots).
      for (let pass = 0; pass < 2 && pending.length; pass++) {
        failures = [];
        for (const c of pending) {
          try {
            await post('/Destiny2/Actions/Items/InsertSocketPlugFree/', {
              plug: { socketIndex: c.socketIndex, socketArrayType: 0, plugItemHash: c.hash },
              itemId: c.item.itemId,
              characterId: saved.characterId,
              membershipType: m.membershipType,
            });
          } catch (err) {
            failures.push({ ...c, error: describeError(err) });
          }
          await pause(SOCKET_GAP_MS);
        }
        pending = failures;
      }
      inventory.invalidate();
      if (failures.length) {
        return stop(
          'some sockets could not be set. The character is wearing the rest of the build.',
          failures.map((f) => `- ${f.line}: ${f.error}`),
        );
      }

      await post('/Destiny2/Actions/Loadouts/SnapshotLoadout/', {
        loadoutIndex: slot - 1,
        characterId: saved.characterId,
        membershipType: m.membershipType,
        nameHash: saved.nameHash,
        colorHash: saved.colorHash,
        iconHash: saved.iconHash,
      });
      inventory.invalidate();
      return text(
        [
          `Restored ${title} from ${file}. ${character} is now wearing that build.`,
          `Backup taken before the restore: ${path.basename(safety)}`,
          'To confirm, wait 1 to 2 minutes and preview the same restore; it should say the slot already matches.',
          ...(unsettable.length ? ['', "Not set from here:", ...unsettable.map((l) => `- ${l}`)] : []),
        ].join('\n'),
      );
    } catch (err) {
      return errorResult(err);
    }
  });
}
