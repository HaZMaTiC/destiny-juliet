/**
 * Armor and weapon mod definitions with in-game text and energy cost, read from the
 * Destiny 2 manifest and cached in ~/.destiny-juliet/mods-v1-<version>.json.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const BASE = 'https://www.bungie.net';
export class ModService {
    apiKey;
    data = null;
    loading = null;
    dir;
    constructor(apiKey, dir) {
        this.apiKey = apiKey;
        this.dir = dir || path.join(os.homedir(), '.destiny-juliet');
    }
    async getJson(url, withKey = false) {
        const res = await fetch(url, withKey ? { headers: { 'X-API-Key': this.apiKey } } : undefined);
        if (!res.ok)
            throw new Error(`Manifest download failed: ${res.status} ${res.statusText}`);
        return (await res.json());
    }
    async get() {
        if (this.data)
            return this.data;
        if (this.loading)
            return this.loading;
        this.loading = this.load().finally(() => {
            this.loading = null;
        });
        return this.loading;
    }
    async load() {
        const manifest = await this.getJson(`${BASE}/Platform/Destiny2/Manifest/`, true);
        const version = manifest.Response.version;
        const file = path.join(this.dir, `mods-v2-${version.replace(/[^\w.-]/g, '_')}.json`);
        try {
            this.data = JSON.parse(await fs.readFile(file, 'utf8'));
            return this.data;
        }
        catch {
            // not cached yet
        }
        const paths = manifest.Response.jsonWorldComponentContentPaths.en;
        console.error('[Mods] Downloading mod definitions (first run, may take a minute)...');
        const [items, stats, perks] = await Promise.all([
            this.getJson(`${BASE}${paths.DestinyInventoryItemDefinition}`),
            this.getJson(`${BASE}${paths.DestinyStatDefinition}`),
            this.getJson(`${BASE}${paths.DestinySandboxPerkDefinition}`),
        ]);
        const out = [];
        const seen = new Map();
        for (const [hash, it] of Object.entries(items)) {
            const category = it.plug?.plugCategoryIdentifier ?? '';
            const name = it.displayProperties?.name;
            if (!name)
                continue;
            const typeLabel = it.itemTypeDisplayName ?? '';
            if (!/^enhancements\.|armor_?mods?|\.mods?\b|artifact|seasonal/i.test(category) && !/artifact/i.test(typeLabel))
                continue;
            if (/^Empty |Locked Armor Mod/.test(name))
                continue;
            const key = `${category}|${name}`;
            const cost = String(it.plug?.energyCost?.energyCost ?? 0);
            const prev = seen.get(key);
            if (prev) {
                if (!prev.cost.split('/').includes(cost))
                    prev.cost += `/${cost}`;
                continue;
            }
            const texts = [];
            if (it.displayProperties?.description)
                texts.push(it.displayProperties.description);
            for (const p of it.perks ?? []) {
                const d = perks[String(p.perkHash)]?.displayProperties?.description;
                if (d && !texts.includes(d))
                    texts.push(d);
            }
            const entry = {
                hash: Number(hash),
                name,
                category,
                type: it.itemTypeDisplayName ?? '',
                cost,
                text: texts.join(' | '),
                stats: (it.investmentStats ?? [])
                    .filter((s) => s.value !== 0)
                    .map((s) => ({
                    stat: stats[String(s.statTypeHash)]?.displayProperties?.name || `#${s.statTypeHash}`,
                    value: s.value,
                })),
            };
            seen.set(key, entry);
            out.push(entry);
        }
        await fs.mkdir(this.dir, { recursive: true });
        await fs.writeFile(file, JSON.stringify(out), 'utf8');
        this.data = out;
        return out;
    }
}
