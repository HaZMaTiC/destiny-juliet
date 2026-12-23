import { authedGet } from '../api/authed.js';
/** Merge profile-wide and one character's live plug sets. */
export function mergePlugSets(p, characterId) {
    const out = {};
    const add = (src) => {
        for (const [k, v] of Object.entries(src ?? {}))
            out[k] = [...(out[k] ?? []), ...v];
    };
    add(p.profilePlugSets?.data?.plugs);
    if (characterId)
        add(p.characterPlugSets?.data?.[characterId]?.plugs);
    return out;
}
export class SocketResolver {
    oauth;
    apiKey;
    items = new Map();
    plugSets = new Map();
    constructor(oauth, apiKey) {
        this.oauth = oauth;
        this.apiKey = apiKey;
    }
    async itemDef(hash) {
        const hit = this.items.get(hash);
        if (hit)
            return hit;
        const d = await authedGet(this.oauth, this.apiKey, `/Destiny2/Manifest/DestinyInventoryItemDefinition/${hash}/`);
        const def = {
            name: d.displayProperties?.name ?? `#${hash}`,
            itemType: d.itemType ?? 0,
            classType: d.classType ?? 3,
            bucketHash: d.inventory?.bucketTypeHash ?? 0,
            tierName: d.inventory?.tierTypeName ?? '',
            socketEntries: d.sockets?.socketEntries ?? [],
            socketCategories: d.sockets?.socketCategories ?? [],
        };
        this.items.set(hash, def);
        return def;
    }
    async plugSet(hash) {
        const hit = this.plugSets.get(hash);
        if (hit)
            return hit;
        const d = await authedGet(this.oauth, this.apiKey, `/Destiny2/Manifest/DestinyPlugSetDefinition/${hash}/`);
        const list = [...new Set((d.reusablePlugItems ?? []).map((p) => p.plugItemHash))];
        this.plugSets.set(hash, list);
        return list;
    }
    /**
     * Candidate plug hashes per socket index: live reusable plugs for the instance first,
     * then the definition's plug sets and fixed reusable plugs.
     */
    async candidates(itemHash, reusable, liveSets) {
        const def = await this.itemDef(itemHash);
        const out = new Map();
        for (let i = 0; i < def.socketEntries.length; i++) {
            const e = def.socketEntries[i];
            const list = [];
            for (const p of reusable?.[String(i)] ?? [])
                list.push(p.plugItemHash);
            for (const ps of [e.reusablePlugSetHash, e.randomizedPlugSetHash]) {
                if (!ps)
                    continue;
                // Unlock-based plug sets (artifact perks, some subclass/armour sets) are only
                // populated live, per profile or character.
                for (const p of liveSets?.[String(ps)] ?? [])
                    if (p.canInsert !== false)
                        list.push(p.plugItemHash);
                list.push(...(await this.plugSet(ps)));
            }
            for (const p of e.reusablePlugItems ?? [])
                list.push(p.plugItemHash);
            if (e.singleInitialItemHash)
                list.push(e.singleInitialItemHash);
            out.set(i, [...new Set(list.filter(Boolean))]);
        }
        return out;
    }
}
