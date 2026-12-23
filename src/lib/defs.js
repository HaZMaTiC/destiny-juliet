/**
 * Compact manifest definitions for JULIET's inventory tools.
 *
 * Downloads (once per manifest version) the parts of the Destiny 2 manifest needed to
 * describe a weapon instance: weapon definitions with their socket categories, plug
 * definitions (perk names and types), stat names and socket category names. Stored as
 * one compact JSON file in ~/.destiny-juliet/defs-<version>.json.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const BASE = 'https://www.bungie.net';
export class DefsCache {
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
            throw new Error(`Manifest download failed: ${res.status} ${res.statusText} (${url})`);
        return (await res.json());
    }
    /** Loads definitions, downloading them if the manifest version changed. */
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
        const file = path.join(this.dir, `defs-v8-${version.replace(/[^\w.-]/g, '_')}.json`);
        try {
            this.data = JSON.parse(await fs.readFile(file, 'utf8'));
            return this.data;
        }
        catch {
            // not cached yet
        }
        const paths = manifest.Response.jsonWorldComponentContentPaths.en;
        console.error('[DefsCache] Downloading manifest definitions (first run, may take a minute)...');
        const [items, stats, socketCats, loNames, loColors, loIcons, collectibles, vendors, objectives,] = await Promise.all([
            this.getJson(`${BASE}${paths.DestinyInventoryItemDefinition}`),
            this.getJson(`${BASE}${paths.DestinyStatDefinition}`),
            this.getJson(`${BASE}${paths.DestinySocketCategoryDefinition}`),
            this.getJson(`${BASE}${paths.DestinyLoadoutNameDefinition}`),
            this.getJson(`${BASE}${paths.DestinyLoadoutColorDefinition}`),
            this.getJson(`${BASE}${paths.DestinyLoadoutIconDefinition}`),
            this.getJson(`${BASE}${paths.DestinyCollectibleDefinition}`),
            this.getJson(`${BASE}${paths.DestinyVendorDefinition}`),
            this.getJson(`${BASE}${paths.DestinyObjectiveDefinition}`),
        ]);
        const seasonDefs = paths.DestinySeasonDefinition
            ? await this.getJson(`${BASE}${paths.DestinySeasonDefinition}`)
            : {};
        const weapons = {};
        const plugs = {};
        const gear = {};
        const misc = {};
        for (const [hash, it] of Object.entries(items)) {
            const name = it.displayProperties?.name ?? '';
            if (it.itemType === 3 && name) {
                weapons[hash] = {
                    n: name,
                    t: it.itemTypeDisplayName ?? '',
                    r: it.inventory?.tierTypeName ?? '',
                    a: it.equippingBlock?.ammoType ?? 0,
                    b: it.inventory?.bucketTypeHash ?? 0,
                    ch: it.collectibleHash ?? 0,
                    src: it.collectibleHash
                        ? (collectibles[String(it.collectibleHash)]?.sourceString ?? '')
                        : '',
                    sn: it.seasonHash ?? 0,
                    wm: it.iconWatermark ?? '',
                    sc: (it.sockets?.socketCategories ?? []).map((c) => [
                        c.socketCategoryHash,
                        c.socketIndexes,
                    ]),
                };
            }
            else if (name &&
                ([2, 14, 16, 21, 22, 24, 28].includes(it.itemType ?? -1) ||
                    /artifact/i.test(it.itemTypeDisplayName ?? ''))) {
                gear[hash] = [
                    name,
                    it.itemTypeDisplayName ?? '',
                    it.classType ?? 3,
                    it.inventory?.bucketTypeHash ?? 0,
                    it.inventory?.tierTypeName ?? '',
                ];
            }
            else if (name &&
                !it.plug &&
                ([1, 9].includes(it.itemType ?? -1) || it.inventory?.bucketTypeHash === 1469714392)) {
                misc[hash] = name;
            }
            else if (it.plug && name) {
                plugs[hash] = {
                    n: name,
                    t: it.itemTypeDisplayName ?? '',
                    p: it.plug.plugCategoryIdentifier ?? '',
                };
            }
        }
        const statNames = {};
        for (const [hash, s] of Object.entries(stats)) {
            if (s.displayProperties?.name)
                statNames[hash] = s.displayProperties.name;
        }
        const catNames = {};
        for (const [hash, c] of Object.entries(socketCats)) {
            if (c.displayProperties?.name)
                catNames[hash] = c.displayProperties.name;
        }
        const collectibleDefs = {};
        for (const [hash, c] of Object.entries(collectibles)) {
            const n = c.displayProperties?.name;
            if (!n || !c.itemHash)
                continue;
            const it = items[String(c.itemHash)];
            const TIER = {
                6: 'Exotic',
                5: 'Legendary',
                4: 'Rare',
                3: 'Common',
                2: 'Basic',
            };
            const armorBuckets = [3448274439, 3551918588, 14239492, 20886954, 1585787867];
            const bucket = it?.inventory?.bucketTypeHash ?? 0;
            collectibleDefs[hash] = [
                n,
                c.itemHash,
                c.sourceString ?? '',
                armorBuckets.includes(bucket) ? 2 : (it?.itemType ?? 0),
                it?.inventory?.tierTypeName || TIER[it?.inventory?.tierType ?? 0] || '',
                it?.classType ?? 3,
                !!it?.plug,
            ];
        }
        const vendorNames = {};
        for (const [hash, v] of Object.entries(vendors))
            if (v.displayProperties?.name)
                vendorNames[hash] = v.displayProperties.name;
        const objectiveDescs = {};
        for (const [hash, o] of Object.entries(objectives))
            if (o.progressDescription)
                objectiveDescs[hash] = o.progressDescription;
        const loadoutNames = {};
        for (const [hash, n] of Object.entries(loNames))
            if (n.name)
                loadoutNames[hash] = n.name;
        const byIndex = (o) => Object.entries(o)
            .sort((a, b) => (a[1].index ?? 0) - (b[1].index ?? 0))
            .map(([h]) => Number(h));
        this.data = {
            version,
            weapons,
            plugs,
            stats: statNames,
            socketCategories: catNames,
            gear,
            misc,
            collectibles: collectibleDefs,
            vendors: vendorNames,
            objectives: objectiveDescs,
            loadoutNames,
            loadoutColors: byIndex(loColors),
            loadoutIcons: byIndex(loIcons),
            seasons: Object.fromEntries(Object.entries(seasonDefs)
                .filter(([, s]) => s.displayProperties?.name)
                .map(([h, s]) => [h, `${s.seasonNumber ?? '?'}: ${s.displayProperties?.name}`])),
        };
        await fs.mkdir(this.dir, { recursive: true });
        await fs.writeFile(file, JSON.stringify(this.data));
        console.error(`[DefsCache] Cached ${Object.keys(weapons).length} weapons and ${Object.keys(plugs).length} plugs (manifest ${version})`);
        return this.data;
    }
}
