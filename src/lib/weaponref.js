/**
 * Static weapon reference (no account data): one row per weapon with type, ammo, element,
 * intrinsic frame and intrinsic Champion symbol (breakerType). Cached in
 * ~/.destiny-juliet/weaponref-v2-<version>.json.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const BASE = 'https://www.bungie.net';
const BREAKERS = { 1: 'Barrier', 2: 'Overload', 3: 'Unstoppable' };
const AMMO = { 1: 'Primary', 2: 'Special', 3: 'Heavy' };
const ELEMENTS = { 1: 'Kinetic', 2: 'Arc', 3: 'Solar', 4: 'Void', 6: 'Stasis', 7: 'Strand' };
const INTRINSIC_CATEGORY = 3956125808;
export class WeaponRefService {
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
        const file = path.join(this.dir, `weaponref-v2-${version.replace(/[^\w.-]/g, '_')}.json`);
        try {
            this.data = JSON.parse(await fs.readFile(file, 'utf8'));
            return this.data;
        }
        catch {
            // not cached yet
        }
        const paths = manifest.Response.jsonWorldComponentContentPaths.en;
        console.error('[WeaponRef] Downloading item definitions (first run, may take a minute)...');
        const [items, collectibles, perkDefs] = await Promise.all([
            this.getJson(`${BASE}${paths.DestinyInventoryItemDefinition}`),
            this.getJson(`${BASE}${paths.DestinyCollectibleDefinition}`),
            this.getJson(`${BASE}${paths.DestinySandboxPerkDefinition}`),
        ]);
        const champFromText = (t) => {
            if (/anti-?barrier|shield-?piercing|barrier champion/i.test(t))
                return 'Barrier';
            if (/anti-?overload|disrupt|overload champion/i.test(t))
                return 'Overload';
            if (/anti-?unstoppable|stagger|unstoppable champion/i.test(t))
                return 'Unstoppable';
            return '';
        };
        const out = [];
        const seen = new Set();
        for (const [hash, it] of Object.entries(items)) {
            const name = it.displayProperties?.name;
            if (it.itemType !== 3 || !name || it.redacted)
                continue;
            const tier = it.inventory?.tierTypeName ?? '';
            if (!/Legendary|Exotic|Rare|Common|Uncommon/i.test(tier))
                continue;
            let frame = '';
            const cat = it.sockets?.socketCategories?.find((c) => c.socketCategoryHash === INTRINSIC_CATEGORY);
            const idx = cat?.socketIndexes?.[0];
            const plugHash = idx === undefined ? undefined : it.sockets?.socketEntries?.[idx]?.singleInitialItemHash;
            let perkNames = '';
            let perkChampion = '';
            if (plugHash) {
                const plug = items[String(plugHash)];
                frame = plug?.displayProperties?.name ?? '';
                const names = [];
                for (const pk of plug?.perks ?? []) {
                    const d = perkDefs[String(pk.perkHash)]?.displayProperties;
                    if (d?.name)
                        names.push(d.name);
                    // only the perk's own name or a short description counts as a Champion marker
                    if (!perkChampion)
                        perkChampion = champFromText(d?.name ?? '');
                }
                perkNames = names.join(' | ');
                if (!perkChampion)
                    perkChampion = BREAKERS[plug?.breakerType ?? 0] ?? '';
            }
            const row = {
                hash: Number(hash),
                name,
                type: it.itemTypeDisplayName ?? '',
                tier,
                ammo: AMMO[it.equippingBlock?.ammoType ?? 0] ?? '',
                element: ELEMENTS[it.defaultDamageType ?? 0] ?? '',
                frame,
                champion: BREAKERS[it.breakerType ?? 0] ?? perkChampion,
                perks: perkNames,
                source: it.collectibleHash ? (collectibles[String(it.collectibleHash)]?.sourceString ?? '') : '',
            };
            const key = `${name}|${row.type}|${row.frame}|${row.champion}|${row.element}`;
            if (seen.has(key))
                continue;
            seen.add(key);
            out.push(row);
        }
        await fs.mkdir(this.dir, { recursive: true });
        await fs.writeFile(file, JSON.stringify(out), 'utf8');
        this.data = out;
        return out;
    }
}
