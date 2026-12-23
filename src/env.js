// Minimal .env reader. Replaces the dotenv package. Rules follow dotenv's defaults:
// KEY=VALUE per line, optional `export `, # comments, single or double quotes, and values
// already set in the environment are never overridden.
import fs from 'node:fs';

export function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2];
    const q = v[0];
    if ((q === '"' || q === "'") && v.lastIndexOf(q) > 0) {
      v = v.slice(1, v.lastIndexOf(q));
      if (q === '"') v = v.replace(/\\n/g, '\n');
    } else {
      const hash = v.search(/\s#/);
      if (hash >= 0) v = v.slice(0, hash);
      v = v.trim();
    }
    out[m[1]] = v;
  }
  return out;
}

/** Loads a .env file into `env` without overriding existing values. Returns the keys it added. */
export function loadEnvFile(file, env = process.env) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw new Error(`Cannot read ${file}: ${err.message}`);
  }
  const added = [];
  for (const [k, v] of Object.entries(parseEnv(text))) {
    if (env[k] === undefined) {
      env[k] = v;
      added.push(k);
    }
  }
  return added;
}
