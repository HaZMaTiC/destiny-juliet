import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from '../mcp/zshim.js';
import { CLASSES, ELEMENTS } from '../lib/subclass.js';
export function registerSubclassTools(server, subclass, exportDir) {
    server.tool('get_subclass_options', 'List the abilities, aspects and fragments available for a class and element (void, solar, arc, stasis, strand, prismatic), with the in-game text and stat modifiers from the manifest. Filter by kind or by name text. Does not say which ones you have unlocked.', {
        character: z.enum(CLASSES).describe('Class'),
        element: z.enum(ELEMENTS).describe('Subclass element'),
        kind: z
            .enum(['super', 'grenade', 'melee', 'class ability', 'movement', 'aspect', 'facet', 'fragment'])
            .optional(),
        name: z.string().optional().describe('Part of an option name'),
    }, async ({ character, element, kind, name }) => {
        try {
            const all = await subclass.get();
            const rows = all.filter((o) => o.element === element &&
                (o.cls === character || o.cls === 'shared') &&
                (!kind || o.kind === kind) &&
                (!name || o.name.toLowerCase().includes(name.toLowerCase())));
            rows.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
            return {
                content: [
                    {
                        type: 'text',
                        text: JSON.stringify({
                            count: rows.length,
                            options: rows.map(({ hash, name: n, kind: k, cls, text, stats, category }) => ({
                                hash,
                                name: n,
                                kind: k,
                                class: cls,
                                category,
                                text,
                                stats,
                            })),
                        }, null, 2),
                    },
                ],
            };
        }
        catch (err) {
            return {
                content: [
                    { type: 'text', text: `Error: ${err instanceof Error ? err.message : String(err)}` },
                ],
                isError: true,
            };
        }
    });
    server.tool('export_subclass_options', 'Write one markdown reference file per class and element (abilities, aspects, fragments with in-game text and stat effects) to <export dir>/subclasses. Returns the file list.', {}, async () => {
        try {
            const all = await subclass.get();
            const dir = path.join(exportDir || path.join(os.homedir(), '.destiny-juliet', 'exports'), 'subclasses');
            await fs.mkdir(dir, { recursive: true });
            const order = ['super', 'class ability', 'movement', 'melee', 'grenade', 'aspect', 'facet', 'fragment'];
            const titles = {
                super: 'Supers',
                'class ability': 'Class abilities',
                movement: 'Movement',
                melee: 'Melee',
                grenade: 'Grenades',
                aspect: 'Aspects',
                facet: 'Facets',
                fragment: 'Fragments',
            };
            await subclass.get();
            await fs.writeFile(path.join(dir, '_unclassified.txt'), subclass.unclassified.join('\n'), 'utf8');
            const written = [];
            for (const cls of CLASSES) {
                for (const el of ELEMENTS) {
                    const rows = all.filter((o) => o.element === el && (o.cls === cls || o.cls === 'shared') && !/^Empty /.test(o.name));
                    if (!rows.length)
                        continue;
                    const lines = [`# ${cls[0].toUpperCase()}${cls.slice(1)} ${el[0].toUpperCase()}${el.slice(1)}`, ''];
                    for (const k of order) {
                        const group = rows.filter((o) => o.kind === k).sort((a, b) => a.name.localeCompare(b.name));
                        if (!group.length)
                            continue;
                        lines.push(`## ${titles[k]}`, '');
                        for (const o of group) {
                            const stats = o.stats.map((x) => `${x.stat} ${x.value > 0 ? '+' : ''}${x.value}`).join(', ');
                            lines.push(`### ${o.name}`, o.text.replace(/\n+/g, ' '), ...(stats ? [`Stats: ${stats}`] : []), '');
                        }
                    }
                    const file = path.join(dir, `${cls}-${el}.md`);
                    await fs.writeFile(file, lines.join('\n'), 'utf8');
                    written.push(file);
                }
            }
            return { content: [{ type: 'text', text: `Wrote ${written.length} files to ${dir}\n${written.join('\n')}` }] };
        }
        catch (err) {
            return {
                content: [{ type: 'text', text: `Error: ${err instanceof Error ? err.message : String(err)}` }],
                isError: true,
            };
        }
    });
}
