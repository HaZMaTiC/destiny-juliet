// Configuration. Reads the .env in the JULIET home folder.
// Nothing here is a hardcoded path: the runtime folder comes from JULIET_HOME.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from './env.js';

const num = (env, key, def, min, max) => {
  const raw = env[key] ?? String(def);
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${key} must be a number from ${min} to ${max} (got "${raw}")`);
  return n;
};

/** The folder this code lives in (the project root). */
export const CODE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The per-user data folder each system expects. */
export function defaultHome(env = process.env, platform = process.platform) {
  if (platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'JULIET');
  if (platform === 'win32') return path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'JULIET');
  return path.join(env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'juliet');
}

/** Results worth seeing from every Mac: JULIET_SHARED, else iCloud Drive/JULIET when there is one, else the home folder. */
export function resolveShared(env = process.env, platform = process.platform) {
  if (env.JULIET_SHARED) return path.resolve(env.JULIET_SHARED.replace(/^~(?=$|\/)/, os.homedir()));
  const icloud = path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
  return platform === 'darwin' && fs.existsSync(icloud) ? path.join(icloud, 'JULIET') : resolveHome(env);
}

/** Rebuildable downloads. The Mac caches folder for a standard install, else inside the home folder. */
export function resolveCache(env = process.env, platform = process.platform) {
  const home = resolveHome(env);
  return platform === 'darwin' && home === defaultHome(env, platform) ? path.join(os.homedir(), 'Library', 'Caches', 'JULIET', 'server') : path.join(home, 'cache');
}

/** Runtime folder: JULIET_HOME if set, else defaultHome(). Holds .env, tokens, caches, backups. */
export function resolveHome(env = process.env) {
  const h = env.JULIET_HOME && env.JULIET_HOME.trim();
  return path.resolve(h ? h.replace(/^~(?=$|\/)/, os.homedir()) : defaultHome(env));
}

export function loadConfig(env = process.env) {
  const home = resolveHome(env);
  loadEnvFile(path.join(home, '.env'), env);
  const key = env.BUNGIE_API_KEY ?? '';
  if (!/^[a-f0-9]{32}$/i.test(key)) throw new Error('BUNGIE_API_KEY must be a 32 character hex string (see setup)');
  const level = env.LOG_LEVEL ?? 'info';
  if (!['debug', 'info', 'warn', 'error'].includes(level)) throw new Error(`LOG_LEVEL must be debug, info, warn, or error (got "${level}")`);
  return {
    home,
    BUNGIE_API_KEY: key,
    BUNGIE_CLIENT_ID: env.BUNGIE_CLIENT_ID || undefined,
    BUNGIE_CLIENT_SECRET: env.BUNGIE_CLIENT_SECRET || undefined,
    tokenFile: env.JULIET_TOKEN_FILE || path.join(home, 'tokens.json'),
    exportDir: env.JULIET_EXPORT_DIR ? path.resolve(env.JULIET_EXPORT_DIR.replace(/^~(?=$|\/)/, os.homedir())) : path.join(resolveShared(env), 'exports'),
    cacheDir: resolveCache(env),
    damageDir: path.join(resolveShared(env), 'damage'),
    questDir: path.join(resolveShared(env), 'quests'),
    backupDir: path.join(resolveShared(env), 'backups'),
    LOG_LEVEL: level,
    CACHE_TTL_HOURS: num(env, 'CACHE_TTL_HOURS', 24, 1, 168),
    CACHE_MAX_SIZE_MB: num(env, 'CACHE_MAX_SIZE_MB', 100, 50, 500),
    API_RATE_LIMIT_MS: num(env, 'API_RATE_LIMIT_MS', 150, 50, 1000),
    API_MAX_RETRIES: num(env, 'API_MAX_RETRIES', 3, 0, 5),
    API_TIMEOUT_MS: num(env, 'API_TIMEOUT_MS', 30000, 5000, 60000),
    RAIDHUB_API_KEY: env.RAIDHUB_API_KEY || undefined,
    USE_RAIDHUB: String(env.USE_RAIDHUB ?? 'false').toLowerCase() === 'true',
  };
}
