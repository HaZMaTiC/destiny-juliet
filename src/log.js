// Logging goes to standard error only. Standard output carries the MCP protocol, so a stray
// line there (the old server printed a dotenv banner) can break a client.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

export function createLogger(level = 'info') {
  const min = LEVELS[level] ?? LEVELS.info;
  const emit = (name) => (...args) => {
    if (LEVELS[name] >= min) process.stderr.write(`[juliet] ${name}: ${args.map(String).join(' ')}\n`);
  };
  return { debug: emit('debug'), info: emit('info'), warn: emit('warn'), error: emit('error') };
}
