/**
 * Armour set bonuses from the manifest: get_armor_sets.
 * Reads DestinyEquipableItemSetDefinition and DestinySandboxPerkDefinition, so set bonuses
 * can be read for gear the player does not own (e.g. vendor stock).
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from '../mcp/zshim.js';
import { errorResult, text } from '../lib/common.js';
const BASE = 'https://www.bungie.net';
export function registerArmorSetTools(server, apiKey, defs, cacheDir) {
    let cache = null;
    async function getJson(url, withKey = false) {
        const res = await fetch(url, withKey ? { headers: { 'X-API-Key': apiKey } } : undefined);
        if (!res.ok)
            throw new Error(`Download failed: ${res.status} ${res.statusText} (${url})`);
        return (await res.json());
    }
    async function load() {
        if (cache)
            return cache;
        const manifest = await getJson(`${BASE}/Platform/Destiny2/Manifest/`, true);
        const version = manifest.Response.version.replace(/[^\w.-]/g, '_');
        const dir = cacheDir ?? path.join(os.homedir(), '.destiny-juliet');
        const file = path.join(dir, `armorsets-v1-${version}.json`);
        try {
            cache = JSON.parse(await fs.readFile(file, 'utf8'));
            return cache;
        }
        catch {
            /* not cached yet */
        }
        const paths = manifest.Response.jsonWorldComponentContentPaths.en;
        const [sets, perks] = await Promise.all([
            getJson(`${BASE}${paths.DestinyEquipableItemSetDefinition}`),
            getJson(`${BASE}${paths.DestinySandboxPerkDefinition}`),
        ]);
        const out = [];
        for (const [hash, s] of Object.entries(sets)) {
            out.push({
                hash: Number(hash),
                name: s.displayProperties?.name ?? `Set ${hash}`,
                items: s.setItems ?? [],
                perks: (s.setPerks ?? []).map((p) => {
                    const d = perks[String(p.sandboxPerkHash)]?.displayProperties;
                    return {
                        count: p.requiredSetCount ?? 0,
                        name: d?.name ?? `Perk ${p.sandboxPerkHash}`,
                        description: d?.description ?? '',
                    };
                }),
            });
        }
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(file, JSON.stringify(out));
        cache = out;
        return out;
    }
    server.tool('get_armor_sets', 'Armour set bonuses from the manifest (2-piece and 4-piece perks with their text), for any set, owned or not. Search by set name or by the name of an armour piece (e.g. "Luminopotent", "Triumphal Anthem Strides") or give a set hash. Lists the pieces in the set.', {
        name: z.string().optional().describe('Part of a set name or an armour piece name'),
        setHash: z.number().optional().describe('Equipable item set hash'),
        limit: z.number().optional().describe('Max sets to show (default 8)'),
    }, async ({ name, setHash, limit }) => {
        try {
            const all = await load();
            const d = await defs.get();
            let hits = [];
            if (setHash != null)
                hits = all.filter((s) => s.hash === setHash);
            else if (name) {
                const q = name.toLowerCase();
                hits = all.filter((s) => s.name.toLowerCase().includes(q));
                if (!hits.length) {
                    const itemHashes = new Set(Object.entries(d.gear)
                        .filter(([, g]) => g[0].toLowerCase().includes(q))
                        .map(([h]) => Number(h)));
                    hits = all.filter((s) => s.items.some((h) => itemHashes.has(h)));
                }
            }
            else
                return text('Give name or setHash.', true);
            if (!hits.length)
                return text('No matching armour set.');
            const lines = [];
            for (const s of hits.slice(0, limit ?? 8)) {
                lines.push(`**${s.name}** (set ${s.hash})`);
                for (const p of s.perks)
                    lines.push(`  - ${p.count}pc ${p.name}: ${p.description}`);
                const names = [...new Set(s.items.map((h) => d.gear[String(h)]?.[0]).filter(Boolean))];
                if (names.length)
                    lines.push(`  Pieces: ${names.join(', ')}`);
            }
            return text(lines.join('\n'));
        }
        catch (err) {
            return errorResult(err);
        }
    });
}
