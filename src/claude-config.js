// Adds, updates, or removes the JULIET entry in Claude Desktop's config file. Never edits anything else,
// refuses to touch a file it cannot parse, and keeps a timestamped backup before every change.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SERVER_KEY = 'JULIET';

export function defaultConfigPath(platform = process.platform, env = process.env) {
  if (platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  if (platform === 'win32') return path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json');
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Claude', 'claude_desktop_config.json');
}

/** The entry Claude uses to launch the server. Absolute paths, so it never depends on nvm or the shell PATH. */
export function buildEntry({ nodePath = process.execPath, entryFile, home }) {
  return { command: nodePath, args: [entryFile], env: { JULIET_HOME: home } };
}

function readConfig(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { config: {}, existed: false };
    throw new Error(`Cannot read ${file}: ${err.message}`);
  }
  if (!text.trim()) return { config: {}, existed: true };
  try {
    const config = JSON.parse(text);
    if (config === null || typeof config !== 'object' || Array.isArray(config)) throw new Error('top level is not an object');
    return { config, existed: true };
  } catch (err) {
    throw new Error(`${file} is not valid JSON (${err.message}). Nothing was changed. Fix or restore it first.`);
  }
}

function write(file, config, existed) {
  let backup;
  if (existed) {
    backup = `${file}.juliet-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    fs.copyFileSync(file, backup);
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const tmp = `${file}.juliet-tmp`;
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return backup;
}

export function registerServer({ file = defaultConfigPath(), entry, key = SERVER_KEY, dryRun = false }) {
  const { config, existed } = readConfig(file);
  const servers = config.mcpServers && typeof config.mcpServers === 'object' ? config.mcpServers : {};
  const before = servers[key];
  const same = before && JSON.stringify(before) === JSON.stringify(entry);
  const result = { file, key, action: same ? 'unchanged' : before ? 'updated' : 'added', entry, others: Object.keys(servers).filter((k) => k !== key) };
  if (dryRun || same) return result;
  config.mcpServers = { ...servers, [key]: entry };
  result.backup = write(file, config, existed);
  return result;
}

export function unregisterServer({ file = defaultConfigPath(), key = SERVER_KEY, dryRun = false }) {
  const { config, existed } = readConfig(file);
  if (!config.mcpServers || !(key in config.mcpServers)) return { file, key, action: 'absent' };
  if (dryRun) return { file, key, action: 'would remove' };
  const { [key]: _gone, ...rest } = config.mcpServers;
  config.mcpServers = rest;
  return { file, key, action: 'removed', backup: write(file, config, existed) };
}

export function findEntry(file = defaultConfigPath(), key = SERVER_KEY) {
  try {
    return readConfig(file).config.mcpServers?.[key] ?? null;
  } catch {
    return null;
  }
}
