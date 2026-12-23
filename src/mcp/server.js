// A small MCP server over stdio (newline-delimited JSON-RPC 2.0). Replaces the MCP SDK.
// Behavior copied from the frozen contract captured from the original server (1.2.5):
//   - tools/list returns the frozen schemas; prompts/list and prompts/get serve the 6 prompts
//   - ping returns {}; any other method is JSON-RPC error -32601 "Method not found"
//   - an unknown tool, bad arguments, or a thrown handler error come back as a normal result
//     with isError true, not as a JSON-RPC error
import { validate } from './validate.js';

const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07'];
const ERR = { parse: -32700, invalidRequest: -32600, notFound: -32601, invalidParams: -32602, internal: -32603 };

export class McpServer {
  constructor({ name, version, toolSchemas, prompts, log }) {
    this.info = { name, version };
    this.toolSchemas = toolSchemas;
    this.promptDefs = prompts;
    this.log = log;
    this.handlers = new Map();
    this.promptHandlers = new Map();
    this.pending = new Set();
    this.initialized = false;
  }

  /** Registers the handler for a tool. Throws if it is in neither the frozen contract nor the extensions. */
  tool(name, handler) {
    if (!this.toolSchemas[name]) throw new Error(`Tool ${name} is not in the frozen contract or the extensions`);
    if (this.handlers.has(name)) throw new Error(`Tool ${name} registered twice`);
    this.handlers.set(name, handler);
  }

  prompt(name, handler) {
    this.promptHandlers.set(name, handler);
  }

  /** Tools in the contract that have no handler yet. */
  missing() {
    return Object.keys(this.toolSchemas).filter((n) => !this.handlers.has(n));
  }

  listTools() {
    return Object.entries(this.toolSchemas)
      .filter(([n]) => this.handlers.has(n))
      .map(([name, s]) => ({ name, description: s.description, inputSchema: s.inputSchema }));
  }

  async callTool(name, args) {
    const h = this.handlers.get(name);
    const text = (t) => ({ content: [{ type: 'text', text: t }], isError: true });
    if (!h) return text(`MCP error ${ERR.invalidParams}: Tool ${name} not found`);
    const v = validate(this.toolSchemas[name].inputSchema, args);
    if (!v.ok)
      return text(`MCP error ${ERR.invalidParams}: Input validation error: Invalid arguments for tool ${name}: ${JSON.stringify(v.issues, null, 2)}`);
    try {
      return await h(v.value);
    } catch (err) {
      this.log.error(`tool ${name} threw: ${err?.stack ?? err}`);
      return text(err instanceof Error ? err.message : String(err));
    }
  }

  async handle(msg) {
    const { id, method, params } = msg;
    const isRequest = id !== undefined && id !== null;
    if (!method) return null;
    if (!isRequest) {
      if (method === 'notifications/initialized') this.initialized = true;
      return null; // other notifications (cancelled, progress, ...) are accepted and ignored
    }
    const reply = (result) => ({ jsonrpc: '2.0', id, result });
    const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
    switch (method) {
      case 'initialize': {
        const asked = params?.protocolVersion;
        return reply({
          protocolVersion: SUPPORTED.includes(asked) ? asked : SUPPORTED[0],
          capabilities: { completions: {}, prompts: { listChanged: true }, tools: { listChanged: true } },
          serverInfo: this.info,
        });
      }
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: this.listTools() });
      case 'tools/call':
        return reply(await this.callTool(params?.name, params?.arguments ?? {}));
      case 'prompts/list':
        return reply({ prompts: this.promptDefs });
      case 'prompts/get': {
        const h = this.promptHandlers.get(params?.name);
        if (!h) return fail(ERR.invalidParams, `Prompt ${params?.name} not found`);
        try {
          return reply(await h(params?.arguments ?? {}));
        } catch (err) {
          return fail(ERR.internal, err instanceof Error ? err.message : String(err));
        }
      }
      default:
        return fail(ERR.notFound, 'Method not found');
    }
  }

  /** Reads newline-delimited JSON from `input`, writes responses to `output`. Resolves when input ends. */
  serve(input = process.stdin, output = process.stdout) {
    const write = (obj) => output.write(JSON.stringify(obj) + '\n');
    return new Promise((resolve) => {
      let buf = '';
      const run = (line) => {
        if (!line.trim()) return;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          write({ jsonrpc: '2.0', id: null, error: { code: ERR.parse, message: 'Parse error' } });
          return;
        }
        const p = this.handle(msg)
          .then((res) => res && write(res))
          .catch((err) => {
            this.log.error(`internal error: ${err?.stack ?? err}`);
            if (msg.id !== undefined) write({ jsonrpc: '2.0', id: msg.id, error: { code: ERR.internal, message: 'Internal error' } });
          })
          .finally(() => this.pending.delete(p));
        this.pending.add(p);
      };
      input.setEncoding('utf8');
      input.on('data', (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          run(buf.slice(0, i));
          buf = buf.slice(i + 1);
        }
      });
      input.on('end', async () => {
        if (buf.trim()) run(buf);
        await Promise.allSettled([...this.pending]);
        resolve();
      });
    });
  }
}
