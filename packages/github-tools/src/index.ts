import { fingerprint } from './fingerprint.ts';
import saved from './pins.json' with { type: 'json' };

const VERSION = '2026-07-28';
const META = 'io.modelcontextprotocol';

/** The fingerprints that we accepted. Only `npm run pin` changes them, and the change shows in git. */
export const pins: Record<'read' | 'write', Record<string, string>> = saved;

/** Anything with a `fetch`, such as a service binding. */
export interface Server {
  fetch(request: Request): Promise<Response>;
}

export interface PullRequestTarget {
  repositoryId: number;
  pullNumber: number;
  headSha: string;
}

export type ToolResult =
  { ok: true; value: unknown } | { ok: false; error: string; retryAfterSeconds?: number };

/**
 * Connects to one entrance of our MCP server, for one commit of one pull request. Fails when the tools are
 * not exactly the pinned ones. Make a new connection for each piece of work, so the check is never old.
 */
export async function connect(
  server: Server,
  target: PullRequestTarget,
  expected: Record<string, string>,
): Promise<{ call: (tool: string, args?: Record<string, unknown>) => Promise<ToolResult> }> {
  const { repositoryId, pullNumber, headSha } = target;
  const address = `https://codewarden-mcp/repositories/${String(repositoryId)}/pulls/${String(pullNumber)}/commits/${headSha}`;
  const { tools } = await send(server, address, 'tools/list', {});
  await checkPins(tools, expected);
  const names = new Set(Object.keys(expected));

  return {
    async call(tool, args = {}) {
      if (!names.has(tool)) throw new Error('This tool is not pinned');
      const result = await send(server, address, 'tools/call', { name: tool, arguments: args });
      const [content] = Array.isArray(result.content) ? (result.content as unknown[]) : [];
      if (!isRecord(content) || typeof content.text !== 'string') throw unexpected();
      const value: unknown = JSON.parse(content.text);
      if (result.isError !== true) return { ok: true, value };
      if (!isRecord(value) || typeof value.error !== 'string') throw unexpected();
      const { error, retryAfterSeconds } = value;
      return {
        ok: false,
        error,
        ...(typeof retryAfterSeconds === 'number' ? { retryAfterSeconds } : {}),
      };
    },
  };
}

async function checkPins(tools: unknown, expected: Record<string, string>): Promise<void> {
  const wanted = new Map(Object.entries(expected));
  let same = Array.isArray(tools) && tools.length === wanted.size;
  for (const tool of Array.isArray(tools) ? (tools as unknown[]) : []) {
    const name = isRecord(tool) && typeof tool.name === 'string' ? tool.name : '';
    const pin = wanted.get(name);
    // Taking it out means that a second tool with the same name fails.
    wanted.delete(name);
    same &&= pin !== undefined && pin === (await fingerprint(tool));
  }
  if (!same) throw new Error('The tools of the MCP server are not the pinned ones');
}

async function send(
  server: Server,
  address: string,
  method: string,
  params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const headers = new Headers({
    accept: 'application/json, text/event-stream',
    'content-type': 'application/json',
    'mcp-protocol-version': VERSION,
    'mcp-method': method,
  });
  if (typeof params.name === 'string') headers.set('mcp-name', params.name);
  const _meta = {
    [`${META}/protocolVersion`]: VERSION,
    [`${META}/clientCapabilities`]: {},
    [`${META}/clientInfo`]: { name: 'codewarden', version: '1.0.0' },
  };
  const response = await server.fetch(
    new Request(address, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta } }),
    }),
  );
  const message: unknown = await response.json();
  if (!response.ok || !isRecord(message) || !isRecord(message.result)) {
    throw new Error(`The MCP server refused the message (${String(response.status)})`);
  }
  return message.result;
}

const unexpected = () => new Error('Unexpected answer from the MCP server');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
