import { NotSignedInError } from '../auth/oauth.js';
export function registerArtifactTools(server, inventory, defsCache) {
    server.tool('list_artifacts', 'List every seasonal artifact the account holds (equipped, in character inventories, or in the vault) with item ids. Use get_item with an id and options to read its perk tiers and perks, and equip_items to switch artifacts.', {}, async () => {
        try {
            const [defs, chars, profile] = await Promise.all([
                defsCache.get(),
                inventory.getCharacters(),
                inventory.getProfileRaw([102, 201, 205]),
            ]);
            const rows = [];
            const scan = (items, where, equipped) => {
                for (const it of items ?? []) {
                    const g = defs.gear[String(it.itemHash)];
                    if (!g || !/artifact/i.test(g[1]))
                        continue;
                    rows.push({
                        name: g[0],
                        type: g[1],
                        itemHash: it.itemHash,
                        itemId: it.itemInstanceId ?? null,
                        location: where,
                        equipped,
                    });
                }
            };
            scan(profile.profileInventory?.data?.items, 'Vault/Account', false);
            for (const [id, c] of Object.entries(profile.characterInventories?.data ?? {}))
                scan(c.items, chars.get(id) ?? id, false);
            for (const [id, c] of Object.entries(profile.characterEquipment?.data ?? {}))
                scan(c.items, chars.get(id) ?? id, true);
            return {
                content: [{ type: 'text', text: JSON.stringify({ count: rows.length, artifacts: rows }, null, 2) }],
            };
        }
        catch (err) {
            const msg = err instanceof NotSignedInError
                ? err.message
                : `Error: ${err instanceof Error ? err.message : String(err)}`;
            return { content: [{ type: 'text', text: msg }], isError: true };
        }
    });
}
