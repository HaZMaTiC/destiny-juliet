/**
 * Champion stun data (DestinyInventoryItemDefinition.breakerType) for weapons and
 * plugs, cached in ~/.destiny-juliet/champions-v1-<version>.json.
 * breakerType: 1 = Barrier (shield-piercing), 2 = Overload (disruption), 3 = Unstoppable (stagger).
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const BASE = 'https://www.bungie.net';
export const BREAKER_NAMES = { 1: 'Barrier', 2: 'Overload', 3: 'Unstoppable' };
export class ChampionService {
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
        const file = path.join(this.dir, `champions-v1-${version.replace(/[^\w.-]/g, '_')}.json`);
        try {
            this.data = JSON.parse(await fs.readFile(file, 'utf8'));
            return this.data;
        }
        catch {
            // not cached yet
        }
        const paths = manifest.Response.jsonWorldComponentContentPaths.en;
        console.error('[Champions] Downloading item definitions (first run, may take a minute)...');
        const items = await this.getJson(`${BASE}${paths.DestinyInventoryItemDefinition}`);
        const out = [];
        for (const [hash, it] of Object.entries(items)) {
            const bt = it.breakerType ?? 0;
            const name = it.displayProperties?.name;
            if (!bt || !name)
                continue;
            const isWeapon = it.itemType === 3;
            if (!isWeapon && !it.plug)
                continue;
            out.push({
                hash: Number(hash),
                name,
                kind: isWeapon ? 'weapon' : 'plug',
                type: it.itemTypeDisplayName ?? '',
                tier: it.inventory?.tierTypeName ?? '',
                champion: BREAKER_NAMES[bt] ?? `#${bt}`,
                category: it.plug?.plugCategoryIdentifier ?? '',
                text: (it.displayProperties?.description ?? '').replace(/\n+/g, ' '),
            });
        }
        await fs.mkdir(this.dir, { recursive: true });
        await fs.writeFile(file, JSON.stringify(out), 'utf8');
        this.data = out;
        return out;
    }
}
