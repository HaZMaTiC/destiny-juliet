import { z } from '../mcp/zshim.js';
import { CLARITY_CREDIT } from '../lib/clarity.js';
function fail(err) {
    return {
        content: [
            { type: 'text', text: `Error: ${err instanceof Error ? err.message : String(err)}` },
        ],
        isError: true,
    };
}
export function registerClarityTools(server, clarity) {
    server.tool('get_clarity', 'Look up Clarity community-verified tooltip text (exact perk, trait, mod, fragment, aspect, and exotic numbers) by name. Tiers read 1|2|3 (copies of a mod); PvE values come first with PvP in [brackets]; "?" means the value is unknown, so never fill it in. Always credit Clarity when quoting. Refreshes its local copy when Clarity publishes a new version.', {
        name: z
            .string()
            .min(1)
            .describe('Perk, mod, fragment, aspect, or exotic name, or part of one'),
        type: z
            .string()
            .optional()
            .describe('Part of the Clarity type, e.g. "Armor Mod", "Weapon Trait", "Subclass Fragment", "Exotic"'),
        exact: z.boolean().optional().describe('Match the whole name exactly'),
        limit: z.number().int().min(1).max(25).optional().describe('Max entries (default 5)'),
        refresh: z.boolean().optional().describe('Force a fresh download'),
    }, async ({ name, type, exact, limit, refresh }) => {
        try {
            await clarity.load(refresh);
            const { matches, total } = clarity.find(name, { type, exact, limit });
            const info = clarity.info();
            const body = {
                credit: CLARITY_CREDIT,
                databaseVersion: info.version,
                localCopyFetched: info.fetchedOn,
                warning: info.staleCopy
                    ? 'Could not reach Clarity, so this is the cached copy and may be stale.'
                    : undefined,
                totalMatches: total,
                matches,
                note: total === 0
                    ? 'No match. Try a shorter name or drop type and exact. Do not guess the value.'
                    : undefined,
            };
            return { content: [{ type: 'text', text: JSON.stringify(body, null, 2) }] };
        }
        catch (err) {
            return fail(err);
        }
    });
}
