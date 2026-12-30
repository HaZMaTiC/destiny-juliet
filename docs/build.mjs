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

const WRITES = new Set(['equip_items', 'equip_loadout', 'transfer_items', 'set_sockets', 'set_perks', 'set_lock', 'snapshot_loadout', 'rename_loadout', 'clear_loadout', 'pull_from_postmaster', 'set_dim', 'armor_sweep', 'restore_loadout']);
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

// Minimal markdown to HTML for docs/SETUP.md: headings, paragraphs, lists, code fences, `code`, **bold**, and bare links.
const inline = (text) => text.split(/(`[^`]+`)/).map((part) => {
  if (/^`[^`]+`$/.test(part)) return `<code>${esc(part.slice(1, -1))}</code>`;
  return esc(part).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(https?:\/\/[^\s<]*[^\s<.,:;)])/g, '<a href="$1">$1</a>');
}).join('');
function mdToHtml(md) {
  const out = [];
  let para = [], list = null, fence = null;
  const flushPara = () => { if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`); para = []; };
  const flushList = () => { if (list) out.push(`<${list.tag}${list.start > 1 ? ` start="${list.start}"` : ''}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; };
  for (const line of md.split('\n')) {
    if (fence) { if (line.startsWith('```')) { out.push(`<pre><code>${esc(fence.join('\n'))}</code></pre>`); fence = null; } else fence.push(line); continue; }
    if (line.startsWith('```')) { flushPara(); flushList(); fence = []; continue; }
    let m;
    if ((m = /^(#{1,3}) (.*)/.exec(line))) { flushPara(); flushList(); if (m[1].length > 1) out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
    if ((m = /^(\d+)\. (.*)/.exec(line))) { flushPara(); if (!list || list.tag !== 'ol') { flushList(); list = { tag: 'ol', start: Number(m[1]), items: [] }; } list.items.push(m[2]); continue; }
    if ((m = /^- (.*)/.exec(line))) { flushPara(); if (!list || list.tag !== 'ul') { flushList(); list = { tag: 'ul', items: [] }; } list.items.push(m[1]); continue; }
    if (!line.trim()) { flushPara(); flushList(); continue; }
    flushList(); para.push(line.trim());
  }
  flushPara(); flushList();
  return out.join('\n');
}
const setupMd = fs.readFileSync(path.join(here, 'SETUP.md'), 'utf8').split('\n## If you are Claude')[0];
const setupHtml = mdToHtml(setupMd);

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

${setupHtml}

<h2>Safety rules for write tools</h2>
<ul><li><code>equip_items</code>, <code>transfer_items</code>, <code>set_lock</code>, <code>set_sockets</code>, and <code>set_perks</code> apply when <code>dryRun</code> is omitted, so pass <code>dryRun: true</code> to preview. <code>set_dim</code> and <code>restore_loadout</code> preview by default.</li>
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
