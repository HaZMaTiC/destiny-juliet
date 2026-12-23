/**
 * Subclass option definitions (abilities, aspects, fragments) with their in-game text and
 * stat modifiers, read from the Destiny 2 manifest and cached in
 * ~/.destiny-juliet/subclass-<version>.json.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const BASE = 'https://www.bungie.net';
export const ELEMENTS = ['void', 'solar', 'arc', 'stasis', 'strand', 'prismatic'];
export const CLASSES = ['hunter', 'titan', 'warlock'];
function classify(category) {
    const c = category.toLowerCase();
    const element = ELEMENTS.find((e) => c.includes(e)) ?? (c.includes('prism') ? 'prismatic' : undefined);
    if (!element)
        return null;
    const cls = CLASSES.find((k) => c.includes(k)) ?? 'shared';
    let kind = null;
    if (c.includes('fragment') || c.includes('trinket'))
        kind = 'fragment';
    else if (c.includes('facet'))
        kind = 'facet';
    else if (c.includes('aspect') || c.includes('totem'))
        kind = 'aspect';
    else if (c.includes('super'))
        kind = 'super';
    else if (c.includes('grenade'))
        kind = 'grenade';
    else if (c.includes('melee'))
        kind = 'melee';
    else if (c.includes('class_abilit') || c.includes('class ability'))
        kind = 'class ability';
    else if (c.includes('movement') || c.includes('jump'))
        kind = 'movement';
    return kind ? { kind, element, cls } : null;
}
const CLASS_BY_TYPE = ['titan', 'hunter', 'warlock'];
/** Fallback: classify from the item's own type label, e.g. "Stasis Fragment". */
function classifyByType(typeName, category, classType) {
    const t = typeName.toLowerCase();
    const element = ELEMENTS.find((e) => t.includes(e));
    if (!element)
        return null;
    let kind = null;
    if (t.includes('fragment'))
        kind = 'fragment';
    else if (t.includes('facet'))
        kind = 'facet';
    else if (t.includes('aspect'))
        kind = 'aspect';
    if (!kind)
        return null;
    const c = category.toLowerCase();
    const cls = CLASSES.find((k) => c.includes(k)) ??
        (kind !== 'fragment' && classType !== undefined && classType < 3
            ? CLASS_BY_TYPE[classType]
            : 'shared');
    return { kind, element, cls };
}
export class SubclassService {
    apiKey;
    data = null;
    loading = null;
    /** category | type label pairs that looked relevant but were not classified */
    unclassified = [];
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
        const file = path.join(this.dir, `subclass-v3-${version.replace(/[^\w.-]/g, '_')}.json`);
        try {
            this.data = JSON.parse(await fs.readFile(file, 'utf8'));
            return this.data;
        }
        catch {
            // not cached yet
        }
        const paths = manifest.Response.jsonWorldComponentContentPaths.en;
        console.error('[Subclass] Downloading subclass definitions (first run, may take a minute)...');
        const [items, stats, perks] = await Promise.all([
            this.getJson(`${BASE}${paths.DestinyInventoryItemDefinition}`),
            this.getJson(`${BASE}${paths.DestinyStatDefinition}`),
            this.getJson(`${BASE}${paths.DestinySandboxPerkDefinition}`),
        ]);
        const out = [];
        const seen = new Set();
        for (const [hash, it] of Object.entries(items)) {
            const category = it.plug?.plugCategoryIdentifier;
            const name = it.displayProperties?.name;
            if (!category || !name)
                continue;
            const info = classify(category) ??
                classifyByType(it.itemTypeDisplayName ?? '', category, it.classType);
            if (!info) {
                const label = `${category} | ${it.itemTypeDisplayName ?? ''}`;
                if (/aspect|fragment|facet|totem|trinket|prism|stasis/i.test(label) && !this.unclassified.includes(label))
                    this.unclassified.push(label);
                continue;
            }
            const key = `${category}|${name}`;
            if (seen.has(key))
                continue;
            seen.add(key);
            const texts = [];
            if (it.displayProperties?.description)
                texts.push(it.displayProperties.description);
            for (const p of it.perks ?? []) {
                const d = perks[String(p.perkHash)]?.displayProperties?.description;
                if (d && !texts.includes(d))
                    texts.push(d);
            }
            out.push({
                hash: Number(hash),
                name,
                ...info,
                category,
                text: texts.join(' | '),
                stats: (it.investmentStats ?? [])
                    .filter((s) => s.value !== 0)
                    .map((s) => ({
                    stat: stats[String(s.statTypeHash)]?.displayProperties?.name || `#${s.statTypeHash}`,
                    value: s.value,
                })),
            });
        }
        await fs.mkdir(this.dir, { recursive: true });
        await fs.writeFile(file, JSON.stringify(out), 'utf8');
        this.data = out;
        return out;
    }
}
