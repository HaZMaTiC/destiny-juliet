/** boss_damage: ranks weapons by damage in a boss damage phase, from measured numbers in data files. */
import { loadDamageData, rankDamage } from '../lib/damage.js';
import { errorResult, text } from '../lib/common.js';

export function registerDamageTools(server, dir) {
  server.tool('boss_damage', async (args) => {
    try {
      const data = loadDamageData(dir);
      if (!data.weapons.length) {
        return text(`No damage numbers yet. Add JSON files to ${dir} (format in docs/DAMAGE.md).${data.problems.length ? `\n${data.problems.join('\n')}` : ''}`);
      }
      return text(JSON.stringify(rankDamage(data, args), null, 1));
    } catch (err) {
      return errorResult(err);
    }
  });
}
