// Registers every ported tool group. Each group is called with a legacy-style server shim, so ported code stays close to the original.
import path from 'node:path';
import { legacyServer } from '../mcp/compat.js';
import { registerTools as registerDestinyTools } from './destiny-tools.js';
import { registerInventoryTools } from './inventory-tools.js';
import { registerLoadoutTools } from './loadout-tools.js';
import { registerItemTools } from './item-tools.js';
import { registerArmorTools } from './armor-tools.js';
import { registerArmorSetTools } from './armorset-tools.js';
import { registerSocketTools } from './socket-tools.js';
import { registerPerkTools } from './perk-tools.js';
import { registerAccountTools } from './account-tools.js';
import { registerWishlistTools } from './wishlist-tools.js';
import { registerSubclassTools } from './subclass-tools.js';
import { registerModTools } from './mod-tools.js';
import { registerChampionTools } from './champion-tools.js';
import { registerWeaponRefTools } from './weaponref-tools.js';
import { registerArtifactTools } from './artifact-tools.js';
import { registerClarityTools } from './clarity-tools.js';
import { registerNewsTools } from './news-tools.js';
import { registerDimTools } from './dim-tools.js';
import { registerOptimizerTools } from './optimizer-tools.js';
import { registerProgressTools } from './progress-tools.js';
import { ProgressDefs } from '../lib/progress-defs.js';
import { registerSweepTools } from './sweep-tools.js';
import { registerPopularityTools } from './popularity-tools.js';
import { registerDamageTools } from './damage-tools.js';
import { registerQuestTools } from './quest-tools.js';
import { registerBackupTools } from './backup-tools.js';
import { registerRestoreTools } from './restore-tools.js';
import { authedGet, authedPost } from '../api/authed.js';
import { QuestDefs } from '../lib/quests.js';
import { registerLeaderboardTools } from './leaderboard-tools.js';
import { registerRaidHubTools } from './raidhub-tools.js';
import { setRaidHubCacheDir } from '../services/raidhub-cache.js';
import { DefsCache } from '../lib/defs.js';
import { InventoryService } from '../lib/inventory.js';
import { SocketResolver } from '../lib/sockets.js';
import { WishlistService } from '../lib/wishlist.js';
import { SubclassService } from '../lib/subclass.js';
import { ModService } from '../lib/mods.js';
import { ChampionService } from '../lib/champions.js';
import { WeaponRefService } from '../lib/weaponref.js';
import { ClarityService } from '../lib/clarity.js';
import { NewsService } from '../lib/news.js';
import { DimService } from '../lib/dim.js';

// Write tools can be held back by name. Empty now that phase 4 has started (every write tool defaults to a dry run).
export const HELD_BACK = new Set([]);

export function registerAllTools(server, { bungie, manifest, oauth = null, config = null, held = HELD_BACK }) {
  const legacy = legacyServer(server, manifest, { skip: held });
  registerDestinyTools(legacy, bungie, manifest);
  if (!config) return;
  const apiKey = config.BUNGIE_API_KEY;
  const cache = config.cacheDir ?? path.join(config.home, 'cache');
  // These need no sign-in.
  registerClarityTools(legacy, new ClarityService(path.join(cache, 'clarity')));
  registerNewsTools(legacy, new NewsService(apiKey));
  registerLeaderboardTools(legacy);
  setRaidHubCacheDir(path.join(cache, 'raidhub'));
  registerRaidHubTools(legacy, undefined);
  registerDamageTools(server, config.damageDir ?? path.join(config.home, 'damage'));
  if (!oauth) return;
  const exportDir = config.exportDir;
  const defs = new DefsCache(apiKey, cache);
  const inventory = new InventoryService(oauth, apiKey, defs);
  const sockets = new SocketResolver(oauth, apiKey);
  const wishlist = new WishlistService(cache);
  registerInventoryTools(legacy, inventory, exportDir);
  registerPerkTools(legacy, oauth, apiKey, inventory);
  registerLoadoutTools(legacy, oauth, apiKey, inventory);
  let equipItems; // restore_loadout reuses the equip_items handler to move and equip gear
  const captureEquip = {
    tool(name, description, schema, handler) {
      if (name === 'equip_items') equipItems = handler;
      legacy.tool(name, description, schema, handler);
    },
  };
  registerItemTools(captureEquip, oauth, apiKey, inventory, defs);
  registerArmorTools(legacy, oauth, apiKey, inventory, defs, sockets, exportDir);
  registerSocketTools(legacy, oauth, apiKey, inventory, defs, sockets);
  registerArmorSetTools(legacy, apiKey, defs, cache);
  registerAccountTools(legacy, oauth, apiKey, inventory, defs, sockets);
  registerWishlistTools(legacy, inventory, defs, wishlist);
  registerSubclassTools(legacy, new SubclassService(apiKey, cache), exportDir);
  registerModTools(legacy, new ModService(apiKey, cache), exportDir);
  registerChampionTools(legacy, new ChampionService(apiKey, cache), exportDir);
  registerWeaponRefTools(legacy, new WeaponRefService(apiKey, cache), exportDir);
  registerArtifactTools(legacy, inventory, defs);
  registerDimTools(legacy, new DimService(oauth, apiKey, inventory, path.join(config.home, 'dim')));
  // Extension tools (beyond the frozen 67). armor_sweep is the only one that writes (Ghost mods, previews by default).
  registerProgressTools(legacy, inventory, new ProgressDefs(apiKey, cache));
  registerOptimizerTools(legacy, inventory, defs);
  registerQuestTools(server, inventory, new QuestDefs(apiKey, cache), config.questDir ?? path.join(config.home, 'quests'));
  registerBackupTools(server, inventory, defs, config.backupDir ?? path.join(config.home, 'backups'));
  registerRestoreTools(server, {
    inventory,
    defs,
    sockets,
    backupDir: config.backupDir ?? path.join(config.home, 'backups'),
    equip: (args) => equipItems(args),
    get: (url) => authedGet(oauth, apiKey, url),
    post: (url, body) => authedPost(oauth, apiKey, url, body),
  });
  registerSweepTools(server, oauth, apiKey, inventory, defs, sockets, path.join(config.home, 'sweep'), exportDir || path.join(config.home, 'exports'));
  registerPopularityTools(server, oauth, apiKey, defs, path.join(config.home, 'popularity'), exportDir || path.join(config.home, 'exports'));
  // Warm the wish list in the background. The tool loads it on demand if this fails.
  wishlist.get().catch(() => {});
}
