/** Armor set optimizer (read-only). Schema in src/schemas/extensions.json. */
import { z } from '../mcp/zshim.js';
import { errorResult, text } from '../lib/common.js';
import { buildArmorRows } from './armor-tools.js';
import { formatResult, optimize, STATS } from '../lib/optimizer.js';

const COMPONENTS = [102, 200, 201, 205, 300, 304, 305, 310];

export function registerOptimizerTools(server, inventory, defs) {
  server.tool(
    'optimize_armor',
    'Find armor sets meeting stat targets. Read-only.',
    {
      character: z.enum(['hunter', 'titan', 'warlock']),
      targets: z.record(z.number()).optional(),
      adjust: z.record(z.number()).optional(),
      exotic: z.string().optional(),
      priority: z.array(z.string()).optional(),
      balancedTuning: z.boolean().optional(),
      locations: z.array(z.string()).optional(),
      limit: z.number().optional(),
    },
    async (a) => {
      try {
        const [d, p] = await Promise.all([defs.get(), inventory.getProfileRaw(COMPONENTS)]);
        const rows = buildArmorRows(p, d);
        const opts = {
          character: a.character[0].toUpperCase() + a.character.slice(1),
          targets: a.targets ?? {},
          adjust: a.adjust ?? {},
          exotic: a.exotic ?? 'any',
          priority: a.priority ?? [],
          balancedTuning: a.balancedTuning ?? false,
          locations: a.locations,
          limit: a.limit ?? 5,
        };
        for (const k of [...Object.keys(opts.targets), ...Object.keys(opts.adjust), ...opts.priority])
          if (!STATS.includes(k)) return text(`Unknown stat "${k}". Use: ${STATS.join(', ')}.`, true);
        return text(formatResult(optimize(rows, opts), opts));
      } catch (err) {
        return errorResult(err);
      }
    }
  );
}
