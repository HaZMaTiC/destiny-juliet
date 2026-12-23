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
export function registerModTools(server, mods, exportDir) {
    server.tool('get_mods', 'Look up armor and other plug mods with in-game text, energy cost and stat effects from the manifest. Filter by name text and/or category text (for example "head", "legs", "general").', {
        name: z.string().optional().describe('Part of a mod name'),
        category: z.string().optional().describe('Part of the plug category identifier'),
        limit: z.number().int().min(1).max(200).optional(),
    }, async ({ name, category, limit }) => {
        try {
            const all = await mods.get();
            const rows = all
                .filter((m) => (!name || m.name.toLowerCase().includes(name.toLowerCase())) &&
                (!category || m.category.toLowerCase().includes(category.toLowerCase())))
                .slice(0, limit ?? 50);
            return { content: [{ type: 'text', text: JSON.stringify({ count: rows.length, mods: rows }, null, 2) }] };
        }
        catch (err) {
            return fail(err);
        }
    });
    server.tool('export_mods', 'Write markdown reference files of all mods (grouped by plug category) with text and energy cost to <export dir>/mods. Returns the file list.', {}, async () => {
        try {
            const all = await mods.get();
            const dir = path.join(exportDir || path.join(os.homedir(), '.destiny-juliet', 'exports'), 'mods');
            await fs.mkdir(dir, { recursive: true });
            const groups = new Map();
            for (const m of all) {
                const g = groups.get(m.category) ?? [];
                g.push(m);
                groups.set(m.category, g);
            }
            const written = [];
            for (const [cat, list] of groups) {
                const lines = [`# ${cat}`, ''];
                for (const m of list.sort((a, b) => a.name.localeCompare(b.name))) {
                    const stats = m.stats.map((s) => `${s.stat} ${s.value > 0 ? '+' : ''}${s.value}`).join(', ');
                    lines.push(`### ${m.name} (cost ${m.cost})`, m.text.replace(/\n+/g, ' '), ...(stats ? [`Stats: ${stats}`] : []), '');
                }
                const file = path.join(dir, `${cat.replace(/[^\w.-]/g, '_')}.md`);
                await fs.writeFile(file, lines.join('\n'), 'utf8');
                written.push(file);
            }
            return { content: [{ type: 'text', text: `Wrote ${written.length} files to ${dir}\n${written.join('\n')}` }] };
        }
        catch (err) {
            return fail(err);
        }
    });
}
