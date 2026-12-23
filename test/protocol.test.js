import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';
import { buildServer } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const contract = JSON.parse(fs.readFileSync(path.join(here, '..', 'contract', 'prompts-contract.json'), 'utf8'));
const tools = JSON.parse(fs.readFileSync(path.join(here, '..', 'contract', 'tools-contract.json'), 'utf8'));

async function rpc(server, msgs) {
  const input = new PassThrough();
  const output = new PassThrough();
  const lines = [];
  output.on('data', (d) => lines.push(...String(d).split('\n').filter(Boolean).map((l) => JSON.parse(l))));
  const done = server.serve(input, output);
  for (const m of msgs) input.write(JSON.stringify(m) + '\n');
  input.end();
  await done;
  return lines;
}
const silent = { debug() {}, info() {}, warn() {}, error() {} };
const mk = () => buildServer(silent);

test('initialize returns the same capabilities as the frozen contract', async () => {
  const [r] = await rpc(mk(), [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } }]);
  assert.deepEqual(r.result.capabilities, tools.initialize.capabilities);
  assert.equal(r.result.protocolVersion, '2024-11-05');
  assert.equal(r.result.serverInfo.name, 'juliet');
});

test('ping, unknown method, and unknown tool match the old server', async () => {
  const out = await rpc(mk(), [
    { jsonrpc: '2.0', id: 9, method: 'ping' },
    { jsonrpc: '2.0', id: 10, method: 'resources/list' },
    { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'nope', arguments: {} } },
  ]);
  const by = Object.fromEntries(out.map((o) => [o.id, o]));
  assert.deepEqual(by[9].result, contract.gets['_ping'].result);
  assert.deepEqual(by[10].error, contract.gets['_resources/list'].error);
  assert.deepEqual(by[11].result, contract.gets['_tools/call'].result);
});

test('the 6 prompts list and render identically to the frozen contract', async () => {
  const s = mk();
  const out = await rpc(s, [{ jsonrpc: '2.0', id: 1, method: 'prompts/list' }, ...contract.prompts.map((p, i) => ({ jsonrpc: '2.0', id: 100 + i, method: 'prompts/get', params: { name: p.name, arguments: contract.gets[p.name].arguments } }))]);
  assert.deepEqual(out.find((o) => o.id === 1).result.prompts, contract.prompts);
  contract.prompts.forEach((p, i) => assert.deepEqual(out.find((o) => o.id === 100 + i).result, contract.gets[p.name].response.result, p.name));
});

test('registered tools list with the frozen schema and description (schema parity)', () => {
  const s = mk();
  // Recorded deviation from the frozen descriptions: the product name only (the contract text is the original server's).
  const renamed = { auth_status: (d) => d.replace('Check whether Destiny Zen is signed in', 'Check whether JULIET is signed in') };
  for (const t of tools.tools) {
    assert.deepEqual(s.toolSchemas[t.name].inputSchema, t.inputSchema, t.name);
    const want = renamed[t.name] ? renamed[t.name](t.description) : t.description;
    assert.equal(s.toolSchemas[t.name].description, want, t.name);
  }
  const ext = JSON.parse(fs.readFileSync(path.join(here, '..', 'src', 'schemas', 'extensions.json'), 'utf8'));
  const frozenNames = new Set(tools.tools.map((t) => t.name));
  assert.equal(frozenNames.size, 67);
  for (const n of Object.keys(ext)) assert.ok(!frozenNames.has(n), `${n} must not reuse a frozen name`);
  assert.equal(Object.keys(s.toolSchemas).length, 67 + Object.keys(ext).length);
});

test('registering a tool outside the contract is refused', () => {
  assert.throws(() => mk().tool('not_a_tool', async () => ({})), /not in the frozen contract or the extensions/);
});

test('bad arguments return the old isError shape with a validation message', async () => {
  const s = mk();
  s.tool('set_dim', async () => ({ content: [{ type: 'text', text: 'ran' }] }));
  const [bad, ok] = await rpc(s, [
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'set_dim', arguments: { changes: [{ itemId: 'abc' }] } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'set_dim', arguments: { changes: [{ itemId: '123', tag: 'keep' }] } } },
  ]);
  assert.equal(bad.result.isError, true);
  assert.match(bad.result.content[0].text, /^MCP error -32602: Input validation error: Invalid arguments for tool set_dim:/);
  assert.match(bad.result.content[0].text, /"invalid_format"/);
  assert.equal(ok.result.content[0].text, 'ran');
});

test('a throwing handler becomes an isError result, not a crash', async () => {
  const s = mk();
  s.tool('get_news', async () => { throw new Error('boom'); });
  const [r] = await rpc(s, [{ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_news', arguments: {} } }]);
  assert.deepEqual(r.result, { content: [{ type: 'text', text: 'boom' }], isError: true });
});

test('malformed JSON gets a parse error and the server keeps going', async () => {
  const input = new PassThrough(); const output = new PassThrough(); const lines = [];
  output.on('data', (d) => lines.push(...String(d).split('\n').filter(Boolean).map((l) => JSON.parse(l))));
  const done = mk().serve(input, output);
  input.write('{not json\n'); input.write(JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'ping' }) + '\n'); input.end(); await done;
  assert.equal(lines[0].error.code, -32700);
  assert.deepEqual(lines[1].result, {});
});
