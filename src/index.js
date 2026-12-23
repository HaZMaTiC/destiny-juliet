#!/usr/bin/env node
// J.U.L.I.E.T. entry point. Standard output is reserved for the protocol; everything else goes to standard error.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from './mcp/server.js';
import { createLogger } from './log.js';
import { loadConfig } from './config.js';
import { registerPrompts } from './prompts.js';
import { BungieApiClient } from './api/bungie-client.js';
import { ManifestCache } from './services/manifest-cache.js';
import { BungieOAuth } from './auth/oauth.js';
import { registerAuthTools } from './tools/auth-tools.js';
import { registerAllTools } from './tools/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(here, 'schemas', f), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8'));

// Keep stray console.log calls from corrupting the protocol stream.
console.log = (...a) => process.stderr.write(a.map(String).join(' ') + '\n');

/** The frozen 67 plus any extension tools (src/schemas/extensions.json). An extension may not reuse a frozen name. */
export function loadToolSchemas() {
  const frozen = readJson('tools.json');
  const ext = readJson('extensions.json');
  for (const name of Object.keys(ext)) if (frozen[name]) throw new Error(`Extension tool ${name} collides with a frozen tool`);
  return { ...frozen, ...ext };
}

export function buildServer(log) {
  const server = new McpServer({
    name: 'juliet',
    version: pkg.version,
    toolSchemas: loadToolSchemas(),
    prompts: readJson('prompts.json').prompts,
    log,
  });
  registerPrompts(server);
  return server;
}

async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    process.stderr.write(`[juliet] cannot start: ${err.message}\n`);
    process.exit(1);
  }
  const log = createLogger(config.LOG_LEVEL);
  const server = buildServer(log);
  const bungie = new BungieApiClient(config.BUNGIE_API_KEY, {
    rateLimitMs: config.API_RATE_LIMIT_MS,
    maxRetries: config.API_MAX_RETRIES,
    timeoutMs: config.API_TIMEOUT_MS,
  });
  const manifest = new ManifestCache(config.BUNGIE_API_KEY, {
    ttlHours: config.CACHE_TTL_HOURS,
    maxSizeMb: config.CACHE_MAX_SIZE_MB,
    cacheDir: path.join(config.home, 'cache'),
  });
  // Load the manifest in the background so the server answers immediately. Tools call manifest.ensureReady().
  manifest.ensureReady().then(
    () => log.info(`manifest ready with ${manifest.itemCount} items`),
    (err) => log.error(`manifest unavailable: ${err?.message ?? err}`)
  );
  // Sign-in tools exist only when the OAuth client is configured.
  let oauth = null;
  if (config.BUNGIE_CLIENT_ID && config.BUNGIE_CLIENT_SECRET) {
    oauth = new BungieOAuth({ clientId: config.BUNGIE_CLIENT_ID, clientSecret: config.BUNGIE_CLIENT_SECRET, tokenFile: config.tokenFile });
    registerAuthTools(server, oauth, config.BUNGIE_API_KEY);
  }
  registerAllTools(server, { bungie, manifest, oauth, config });
  server.context = { config, log, bungie, manifest, oauth };
  log.info(`ready: ${server.listTools().length} of ${Object.keys(server.toolSchemas).length} tools registered, home ${config.home}`);
  await server.serve();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
