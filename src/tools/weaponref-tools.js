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
export function registerWeaponRefTools(server, refs, exportDir) {
    server.tool('get_weapon_reference', 'Static weapon reference from the manifest (not account data): weapon type, rarity, ammo, element, intrinsic frame and intrinsic Champion symbol (Barrier, Overload, Unstoppable). Filter by name, champion, type, element, ammo, frame or rarity. Combine with get_weapons / export_weapons to see which ones the player owns.', {
        name: z.string().optional(),
        champion: z.enum(['Barrier', 'Overload', 'Unstoppable', 'Any']).optional().describe('Any = has some intrinsic Champion symbol'),
        type: z.string().optional().describe('e.g. "Fusion", "Pulse"'),
        element: z.string().optional(),
        ammo: z.enum(['Primary', 'Special', 'Heavy']).optional(),
        frame: z.string().optional(),
        tier: z.string().optional().describe('e.g. "Exotic", "Legendary"'),
        limit: z.number().int().min(1).max(300).optional(),
    }, async ({ name, champion, type, element, ammo, frame, tier, limit }) => {
        try {
            const has = (v, q) => !q || v.toLowerCase().includes(q.toLowerCase());
            const rows = (await refs.get())
                .filter((w) => has(w.name, name) &&
                has(w.type, type) &&
                has(w.element, element) &&
                has(w.frame, frame) &&
                has(w.tier, tier) &&
                (!ammo || w.ammo === ammo) &&
                (!champion || (champion === 'Any' ? !!w.champion : w.champion === champion)))
                .slice(0, limit ?? 60);
            return { content: [{ type: 'text', text: JSON.stringify({ count: rows.length, weapons: rows }, null, 2) }] };
        }
        catch (err) {
            return fail(err);
        }
    });
    server.tool('export_weapon_reference', 'Write <export dir>/weapons/weapon-reference.md and weapon-reference.csv: every weapon with type, rarity, ammo, element, frame and intrinsic Champion symbol.', {}, async () => {
        try {
            const all = (await refs.get()).slice().sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
            const dir = path.join(exportDir || path.join(os.homedir(), '.destiny-juliet', 'exports'), 'weapons');
            await fs.mkdir(dir, { recursive: true });
            const q = (s) => `"${s.replace(/"/g, '""')}"`;
            const csv = ['Name,Type,Rarity,Ammo,Element,Frame,Champion,FramePerks,Source', ...all.map((w) => [w.name, w.type, w.tier, w.ammo, w.element, w.frame, w.champion, w.perks, w.source].map(q).join(','))];
            await fs.writeFile(path.join(dir, 'weapon-reference.csv'), csv.join('\n'), 'utf8');
            const md = ['# Weapon reference (manifest, static)', ''];
            for (const c of ['Barrier', 'Overload', 'Unstoppable']) {
                md.push(`## Intrinsic ${c}`, '');
                for (const w of all.filter((x) => x.champion === c))
                    md.push(`- ${w.name} [${w.type}, ${w.tier}, ${w.ammo}, ${w.element}${w.frame ? ', ' + w.frame : ''}]`);
                md.push('');
            }
            await fs.writeFile(path.join(dir, 'weapon-reference.md'), md.join('\n'), 'utf8');
            return { content: [{ type: 'text', text: `Wrote ${all.length} weapons to ${dir}` }] };
        }
        catch (err) {
            return fail(err);
        }
    });
}
