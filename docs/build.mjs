#!/usr/bin/env node
// Builds docs/index.html from the tool schemas. Run: node docs/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => JSON.parse(fs.readFileSync(path.join(here, '..', 'src', 'schemas', f), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8'));
const frozen = read('tools.json');
const ext = read('extensions.json');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const WRITES = new Set(['equip_items', 'equip_loadout', 'transfer_items', 'set_sockets', 'set_perks', 'set_lock', 'snapshot_loadout', 'rename_loadout', 'clear_loadout', 'pull_from_postmaster', 'set_dim']);
const row = (name, t, kind) => {
  const props = Object.keys(t.inputSchema?.properties ?? {});
  const tag = WRITES.has(name) ? 'write' : kind === 'ext' ? 'extension' : 'read';
  return `<tr data-name="${esc(name)}"><td><code>${esc(name)}</code><span class="tag ${tag}">${tag}</span></td><td>${esc(t.description)}${props.length ? `<div class="args">Arguments: ${props.map((p) => `<code>${esc(p)}</code>`).join(' ')}</div>` : ''}</td></tr>`;
};
const rows = [
  ...Object.entries(ext).map(([n, t]) => row(n, t, 'ext')),
  ...Object.entries(frozen).sort(([a], [b]) => a.localeCompare(b)).map(([n, t]) => row(n, t, 'frozen')),
].join('\n');
const total = Object.keys(frozen).length + Object.keys(ext).length;

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>J.U.L.I.E.T.</title>
<style>
:root{color-scheme:light dark;--bg:#fafaf9;--fg:#1c1917;--mut:#57534e;--line:#d6d3d1;--acc:#0e7490;--card:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#161412;--fg:#f5f5f4;--mut:#a8a29e;--line:#3a3532;--acc:#22d3ee;--card:#1f1c1a}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,sans-serif}
main{max-width:860px;margin:0 auto;padding:2rem 1.25rem 4rem}
h1{margin:.2rem 0 0;font-size:2rem}h2{margin-top:2.4rem;border-bottom:1px solid var(--line);padding-bottom:.3rem}
.sub{color:var(--mut)}code,pre{font:13.5px ui-monospace,Menlo,monospace}
pre{background:var(--card);border:1px solid var(--line);border-radius:6px;padding:.7rem .9rem;overflow:auto}
code{background:var(--card);border:1px solid var(--line);border-radius:4px;padding:0 .3em}pre code{border:0;padding:0}
ol li,ul li{margin:.35rem 0}.note{border-left:3px solid var(--acc);padding:.1rem .9rem;color:var(--mut)}
table{width:100%;border-collapse:collapse}td{border-top:1px solid var(--line);padding:.55rem .4rem;vertical-align:top}
td:first-child{white-space:nowrap;width:1%}.args{margin-top:.3rem;color:var(--mut);font-size:.88rem}
.tag{margin-left:.5rem;font-size:.7rem;text-transform:uppercase;letter-spacing:.04em;color:var(--mut)}.tag.write{color:#b45309}.tag.extension{color:var(--acc)}
#q{width:100%;box-sizing:border-box;padding:.55rem .7rem;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--fg);font:inherit}
</style></head><body><main>
<h1>J.U.L.I.E.T.</h1>
<div class="sub">Joint Universal Lore, Intelligence, and Encryption Terminal · version ${esc(pkg.version)} · ${total} tools</div>
<p>A local MCP server for Destiny 2 that talks straight to the Bungie.net API, with zero third-party packages. It runs on your own Mac, and your Bungie sign-in and keys never leave it.</p>

<h2>What you need</h2>
<ul><li>macOS with Claude Desktop, and Node 18 or newer. There is no <code>npm install</code>.</li>
<li>Your own Bungie application: Private, OAuth client type Confidential, redirect URL <code>https://localhost:7777/callback</code>, scopes Read Destiny 2 information plus Move or equip.</li>
<li>Never share the application's key or secret, and never paste them into chat.</li></ul>

<h2>Install</h2>
<ol>
<li>Clone the repo to a folder outside any synced drive:<pre><code>git clone https://github.com/HaZMaTiC/destiny-juliet</code></pre></li>
<li>Make a separate runtime folder, for example <code>~/Developer/destiny-juliet</code>. It holds <code>.env</code>, tokens, caches, and DIM state, and never goes in Git.</li>
<li>Put <code>BUNGIE_API_KEY</code>, <code>BUNGIE_CLIENT_ID</code>, and <code>BUNGIE_CLIENT_SECRET</code> in that folder's <code>.env</code>.</li>
<li>Check the machine:<pre><code>node src/cli.js doctor --home ~/Developer/destiny-juliet</code></pre></li>
<li>Sign in to Bungie (paste-the-code):<pre><code>node src/cli.js auth --home ~/Developer/destiny-juliet</code></pre></li>
<li>Add JULIET to Claude's config (a backup is made):<pre><code>node src/cli.js register --home ~/Developer/destiny-juliet</code></pre></li>
<li>Fully quit Claude with Cmd+Q and reopen it.</li></ol>

<h2>Update</h2>
<ol><li>In the clone, run <code>git pull</code>.</li><li>Run <code>node --test</code>. It takes about a second.</li><li>Fully quit Claude with Cmd+Q and reopen it.</li></ol>
<p class="note">Releases are tagged. Use <code>git checkout &lt;tag&gt;</code> to stay on one.</p>

<h2>Troubleshooting</h2>
<ul><li>Tools missing after an update: Claude was not fully quit. Use Cmd+Q, not the window close button.</li>
<li>Sign-in expired: run the <code>auth</code> command again, then restart Claude.</li>
<li>A write says "already there" or "slot is empty": Bungie reads lag writes by one to three minutes. Wait and retry.</li>
<li>Gear changes fail with a character error: the character must be in orbit, a social space, or offline.</li></ul>

<h2>Safety rules for write tools</h2>
<ul><li><code>equip_items</code>, <code>transfer_items</code>, <code>set_lock</code>, <code>set_sockets</code>, and <code>set_perks</code> apply when <code>dryRun</code> is omitted, so pass <code>dryRun: true</code> to preview. <code>set_dim</code> previews by default.</li>
<li><code>equip_loadout</code>, <code>snapshot_loadout</code>, <code>rename_loadout</code>, <code>clear_loadout</code>, and <code>pull_from_postmaster</code> have no dry run.</li>
<li>Nothing dismantles items, and DIM loadouts are read-only.</li></ul>

<h2>Tool reference</h2>
<p><input id="q" type="search" placeholder="Filter ${total} tools by name or text" aria-label="Filter tools"></p>
<table id="tools">${rows}</table>
<script>
var q=document.getElementById('q'),rows=[].slice.call(document.querySelectorAll('#tools tr'));
q.addEventListener('input',function(){var v=q.value.toLowerCase();rows.forEach(function(r){r.style.display=r.textContent.toLowerCase().indexOf(v)>-1?'':'none'})});
</script>
</main></body></html>
`;
fs.writeFileSync(path.join(here, 'index.html'), html);
console.log(`docs/index.html written: ${total} tools`);
