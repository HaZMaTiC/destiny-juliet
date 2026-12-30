/** quest_tracker: current quest steps, progress, and saved how-to notes. Read-only. */
import { buildQuests, loadQuestNotes } from '../lib/quests.js';
import { errorResult, text } from '../lib/common.js';

const CLASS_NAME = ['titan', 'hunter', 'warlock'];

export function registerQuestTools(server, inventory, questDefs, notesDir) {
  server.tool('quest_tracker', async (args) => {
    try {
      // 201 = character inventories, 202 = progressions (uninstanced objectives), 301 = item objectives.
      const [defs, profile] = await Promise.all([questDefs.get(), inventory.getProfileRaw([200, 201, 202, 301])]);
      const characters = Object.fromEntries(Object.entries(profile.characters?.data ?? {}).map(([id, c]) => [id, CLASS_NAME[c.classType]]));
      const { notes, problems } = loadQuestNotes(notesDir);
      return text(JSON.stringify({ ...buildQuests(profile, defs, characters, { ...args, notes }), problems }, null, 1));
    } catch (err) {
      return errorResult(err);
    }
  });
}
