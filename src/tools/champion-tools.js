import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from '../mcp/zshim.js';
function fail(err) {
    return {
        content: [{ type: 'text', text: `Error: ${err instanceof Error ? err.message : String(err)}` }],
        isError: true,
    };
}
export function registerChampionTools(server, champs, exportDir) {
    server.tool('get_champion_weapons', 'Which weapons (intrinsic Champion symbol) and plugs/mods stun which Champion type (Barrier, Overload, Unstoppable), from the manifest breakerType field. Filter by weapon/mod name, Champion type, kind (weapon or plug) and item type (e.g. "Fusion Rifle").', {
        name: z.string().optional().describe('Part of a weapon or plug name'),
        champion: z.enum(['Barrier', 'Overload', 'Unstoppable']).optional(),
        kind: z.enum(['weapon', 'plug']).optional(),
        type: z.string().optional().describe('Part of the item type label, e.g. "Fusion"'),
        limit: z.number().int().min(1).max(300).optional(),
    }, async ({ name, champion, kind, type, limit }) => {
        try {
            const all = await champs.get();
            const rows = all
                .filter((e) => (!name || e.name.toLowerCase().includes(name.toLowerCase())) &&
                (!champion || e.champion === champion) &&
                (!kind || e.kind === kind) &&
                (!type || e.type.toLowerCase().includes(type.toLowerCase())))
                .slice(0, limit ?? 60);
            return { content: [{ type: 'text', text: JSON.stringify({ count: rows.length, entries: rows }, null, 2) }] };
        }
        catch (err) {
            return fail(err);
        }
    });
    server.tool('export_champion_weapons', 'Write <export dir>/champions/champion-weapons.md: every weapon and plug with an intrinsic Champion symbol, grouped by Champion type.', {}, async () => {
        try {
            const all = await champs.get();
            const dir = path.join(exportDir || path.join(os.homedir(), '.destiny-juliet', 'exports'), 'champions');
            await fs.mkdir(dir, { recursive: true });
            const lines = ['# Champion stuns (manifest breakerType)', ''];
            for (const c of ['Barrier', 'Overload', 'Unstoppable']) {
                for (const k of ['weapon', 'plug']) {
                    const list = all.filter((e) => e.champion === c && e.kind === k).sort((a, b) => a.name.localeCompare(b.name));
                    lines.push(`## ${c} ${k}s (${list.length})`, '');
                    for (const e of list)
                        lines.push(`- ${e.name} [${e.type}${e.tier ? ', ' + e.tier : ''}]${e.category ? ' ' + e.category : ''}`);
                    lines.push('');
                }
            }
            const file = path.join(dir, 'champion-weapons.md');
            await fs.writeFile(file, lines.join('\n'), 'utf8');
            return { content: [{ type: 'text', text: `Wrote ${file}` }] };
        }
        catch (err) {
            return fail(err);
        }
    });
}
