import { HttpError, parseJson, readBody } from '@codewarden/http';
import { type Access, definitions } from './definitions.ts';
import type { Env, Target } from './env.ts';
import { ToolError } from './errors.ts';
import type { Http } from './http-client.ts';
import { isRecord } from './json.ts';
import { runTool } from './tools.ts';

// The small part of MCP 2026-07-28 ("Streamable HTTP") that we need. The official library does the same, but
// needed 12 to 15 ms of CPU time for the first call, and a free Worker has 10. A test lets the official
// client talk to this server.

const VERSION = '2026-07-28';
/** A full review needs up to 90 KB when every letter takes three bytes. */
const MAX_BYTES = 96 * 1024;
const META = 'io.modelcontextprotocol';
const serverInfo = { [`${META}/serverInfo`]: { name: 'codewarden-mcp', version: '1.0.0' } };

type Id = string | number;

/** A message that does not follow the protocol. */
class ProtocolError extends Error {
  readonly status: number;
  readonly code: number;
  readonly data: unknown;

  constructor(status: number, code: number, message: string, data?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function serve(
  request: Request,
  access: Access,
  env: Env,
  http: Http,
): Promise<Response> {
  let id: Id | undefined;
  try {
    if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    // Only browsers send this header, and no browser should ever get here.
    if (request.headers.has('origin')) throw new HttpError(403, 'Not for browsers');
    const target = readTarget(new URL(request.url).pathname, env);
    const message = parseJson(await readBody(request, MAX_BYTES));
    id = readId(message);
    const { method, params } = readMessage(message, request.headers);
    const result = await answer(method, params, access, target, env, http);
    return Response.json({
      jsonrpc: '2.0',
      id,
      result: { resultType: 'complete', ...result, _meta: serverInfo },
    });
  } catch (error) {
    if (error instanceof HttpError) {
      console.warn({ access, refused: error.status, reason: error.message });
      return Response.json({ error: error.message }, { status: error.status });
    }
    const known = error instanceof ProtocolError;
    if (known) console.warn({ access, refused: error.code, reason: error.message });
    else console.error({ access, problem: String(error).slice(0, 500) });
    const body = known
      ? { code: error.code, message: error.message, data: error.data }
      : { code: -32603, message: 'Internal error' };
    return Response.json(
      { jsonrpc: '2.0', ...(id === undefined ? {} : { id }), error: body },
      { status: known ? error.status : 500 },
    );
  }
}

/** The address says what the caller works on: /repositories/1/pulls/2/commits/<sha> */
function readTarget(pathname: string, env: Env): Target {
  const match =
    /^\/repositories\/([1-9]\d{0,15})\/pulls\/([1-9]\d{0,9})\/commits\/([0-9a-f]{40})$/.exec(
      pathname,
    );
  const [, repositoryId, pullNumber, headSha] = match ?? [];
  if (!repositoryId || !pullNumber || !headSha) throw new HttpError(404, 'Not found');
  const repository = new Map(Object.entries(env.REPOSITORIES)).get(repositoryId);
  if (repository === undefined) throw new HttpError(403, 'Repository not allowed');
  return {
    repositoryId: Number(repositoryId),
    repository,
    pullNumber: Number(pullNumber),
    headSha,
  };
}

function readId(message: unknown): Id {
  if (isRecord(message) && message.jsonrpc === '2.0') {
    const { id } = message;
    if (typeof id === 'string' && id.length <= 200) return id;
    if (typeof id === 'number' && Number.isSafeInteger(id)) return id;
  }
  throw new ProtocolError(400, -32600, 'Invalid request');
}

function readMessage(
  message: unknown,
  headers: Headers,
): { method: string; params: Record<string, unknown> } {
  if (!isRecord(message) || typeof message.method !== 'string') {
    throw new ProtocolError(400, -32600, 'Invalid request');
  }
  const { method, params } = message;
  const meta = isRecord(params) ? params._meta : undefined;
  if (!isRecord(params) || !isRecord(meta) || !isRecord(meta[`${META}/clientCapabilities`])) {
    throw new ProtocolError(400, -32602, 'Required fields are missing in "_meta"');
  }
  const version = meta[`${META}/protocolVersion`];
  const rightHeaders =
    headers.get('mcp-protocol-version') === version &&
    headers.get('mcp-method') === method &&
    (method !== 'tools/call' || headers.get('mcp-name') === params.name);
  if (!rightHeaders) throw new ProtocolError(400, -32020, 'The headers do not fit the message');
  if (version !== VERSION) {
    throw new ProtocolError(400, -32022, 'Unsupported protocol version', {
      supported: [VERSION],
      requested: version,
    });
  }
  return { method, params };
}

async function answer(
  method: string,
  params: Record<string, unknown>,
  access: Access,
  target: Target,
  env: Env,
  http: Http,
): Promise<Record<string, unknown>> {
  // "ttlMs: 0" means: do not remember this, because the caller checks the fingerprints again each time.
  const fresh = { ttlMs: 0, cacheScope: 'private' };
  switch (method) {
    case 'server/discover':
      return { supportedVersions: [VERSION], capabilities: { tools: {} }, ...fresh };
    case 'tools/list':
      return { tools: definitions.get(access), ...fresh };
    case 'tools/call':
      return callTool(String(params.name), params.arguments ?? {}, access, target, env, http);
    default:
      throw new ProtocolError(404, -32601, 'Method not found');
  }
}

async function callTool(
  name: string,
  args: unknown,
  access: Access,
  target: Target,
  env: Env,
  http: Http,
): Promise<Record<string, unknown>> {
  const note = {
    access,
    tool: name.slice(0, 50),
    repository: target.repositoryId,
    pr: target.pullNumber,
  };
  try {
    const done = await runTool(name, args, access, target, env, http);
    if (!done) throw new ProtocolError(200, -32602, 'Unknown tool');
    console.log({ ...note, result: 'ok' });
    return { content: [{ type: 'text', text: JSON.stringify(done.value) }], isError: false };
  } catch (error) {
    if (!(error instanceof ToolError)) throw error;
    console.warn({ ...note, result: 'refused', reason: error.message });
    const { message, retryAfterSeconds } = error;
    const text = JSON.stringify({ error: message, retryAfterSeconds });
    return { content: [{ type: 'text', text }], isError: true };
  }
}
