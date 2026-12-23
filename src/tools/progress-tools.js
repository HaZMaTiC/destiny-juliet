/**
 * Progress reads beyond the frozen contract: triumphs, checklists, milestones.
 * Read-only. Schemas live in src/schemas/extensions.json.
 */
import { z } from '../mcp/zshim.js';
import { CLASS_TYPE, CharacterEnum, errorResult, text } from '../lib/common.js';
import { buildChecklists, buildMilestones, buildTriumphs } from '../lib/progress.js';

export function registerProgressTools(server, inventory, progressDefs) {
  server.tool(
    'get_triumphs',
    'Triumphs with progress. Read-only.',
    {
      query: z.string().optional(),
      status: z.enum(['incomplete', 'complete', 'all']).optional(),
      section: z.string().optional(),
      limit: z.number().optional(),
      offset: z.number().optional(),
    },
    async ({ query, status, section, limit, offset }) => {
      try {
        const [defs, p] = await Promise.all([progressDefs.get(), inventory.getProfileRaw([900])]);
        return text(buildTriumphs(p, defs, { query, status, section, limit, offset }));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.tool(
    'get_checklists',
    'Checklist progress. Read-only.',
    { name: z.string().optional(), missingOnly: z.boolean().optional() },
    async ({ name, missingOnly }) => {
      try {
        // 104 = ProfileProgression (account checklists), 202 = CharacterProgressions (per-character checklists).
        const [defs, p] = await Promise.all([progressDefs.get(), inventory.getProfileRaw([104, 202])]);
        return text(buildChecklists(p, defs, { name, missingOnly }));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.tool(
    'get_milestones',
    'Milestones and quests for one character. Read-only.',
    { character: CharacterEnum.optional(), name: z.string().optional() },
    async ({ character, name }) => {
      try {
        const [defs, p] = await Promise.all([progressDefs.get(), inventory.getProfileRaw([200, 202])]);
        const want = CLASS_TYPE[character ?? 'hunter'];
        const id = Object.entries(p.characters?.data ?? {}).find(([, c]) => c.classType === want)?.[0];
        if (!id) return text(`No ${character ?? 'hunter'} character found on this account.`, true);
        return text(buildMilestones(p, defs, id, { name }));
      } catch (err) {
        return errorResult(err);
      }
    }
  );
}
