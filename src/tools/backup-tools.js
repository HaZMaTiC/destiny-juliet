/** backup_loadouts: saves every in-game loadout slot to a local file. Changes nothing in the game. */
import { BACKUP_COMPONENTS, buildBackup, writeBackup } from '../lib/loadout-backup.js';
import { errorResult, text } from '../lib/common.js';

export function registerBackupTools(server, inventory, defs, backupDir) {
  server.tool('backup_loadouts', async () => {
    try {
      const [d, profile] = await Promise.all([defs.get(), inventory.getProfileRaw(BACKUP_COMPONENTS)]);
      const backup = buildBackup(profile, d);
      if (!backup.loadouts.length) return text('No saved loadouts were returned, so no backup was written.', true);
      const file = await writeBackup(backup, backupDir);
      const lines = backup.loadouts.map((l) => {
        const missing = l.items.filter((i) => i.itemHash === null).length;
        return `  ${l.character} slot ${l.slot} ${l.name || '(unnamed)'}: ${l.items.length} items${missing ? ` (${missing} no longer owned)` : ''}`;
      });
      return text([`Backed up ${backup.loadouts.length} loadout(s) to ${file}`, ...lines].join('\n'));
    } catch (err) {
      return errorResult(err);
    }
  });
}
