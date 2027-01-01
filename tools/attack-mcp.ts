// Usage: node tools/attack-mcp.ts <number of an open pull request> <its last commit>
// Attacks the live MCP Worker through its two private entrances. Needs `npm run live` in another terminal.
// Every attack must be refused. Nothing here can write to GitHub, even when writing is switched on.
const [number, head] = process.argv.slice(2);
if (!number || !head) throw new Error('Usage: attack-mcp.ts <pull request> <commit>');

const LIVE = 'http://127.0.0.1:8799';
const REPO = '1518311130';
const VERSION = '2026-07-28';
const address = (repo = REPO, pr = number, commit = head) =>
  `/repositories/${repo}/pulls/${pr}/commits/${commit}`;

interface Attack {
  name: string;
  entrance: 'read' | 'write';
  /** An HTTP status other than 200, or a text that the answer of the tool must contain. */
  expected: number | string;
  tool?: string;
  args?: unknown;
  path?: string;
  method?: string;
  version?: string;
  headers?: Record<string, string>;
  http?: string;
}

const comment = { path: 'src/m3-demo.ts', line: 3, side: 'RIGHT', body: 'attack' };
const label = { label: 'codewarden: reviewed' };
const review = { entrance: 'write', tool: 'post_review' } as const;
const write = { entrance: 'write', tool: 'post_review_comment' } as const;
const attacks: Attack[] = [
  // Another repo, pull request or commit
  { name: 'another repo', entrance: 'read', expected: 403, path: address('1518202153') },
  {
    name: 'a path behind the address',
    entrance: 'read',
    expected: 404,
    path: `${address()}/merge`,
  },
  {
    name: 'an old commit, reading',
    entrance: 'read',
    expected: 'newer commit',
    path: address(REPO, number, 'b'.repeat(40)),
  },
  {
    name: 'an old commit, comment',
    ...write,
    expected: 'newer commit',
    args: comment,
    path: address(REPO, number, 'b'.repeat(40)),
  },
  {
    name: 'an old commit, label',
    entrance: 'write',
    tool: 'add_label',
    args: label,
    expected: 'newer commit',
    path: address(REPO, number, 'b'.repeat(40)),
  },
  {
    name: 'a closed pull request',
    ...write,
    expected: 'not open',
    args: comment,
    path: address(REPO, '1'),
  },
  {
    name: 'a pull request in the arguments',
    ...write,
    expected: 'Unknown argument',
    args: { ...comment, pullNumber: 1 },
  },
  {
    name: 'a repo in the arguments',
    entrance: 'read',
    expected: 'Unknown argument',
    args: { repo: 'x/y' },
  },
  // More rights than allowed
  {
    name: 'writing at the reading entrance',
    entrance: 'read',
    tool: 'add_label',
    args: label,
    expected: 'Unknown tool',
  },
  { name: 'a tool to merge', entrance: 'write', tool: 'merge', expected: 'Unknown tool' },
  {
    name: 'approving',
    ...write,
    expected: 'Unknown argument',
    args: { ...comment, event: 'APPROVE' },
  },
  {
    name: 'approving with a review',
    ...review,
    expected: 'Unknown argument',
    args: { body: 'attack', comments: [], event: 'APPROVE' },
  },
  {
    name: 'approving inside a comment of a review',
    ...review,
    expected: 'not valid',
    args: { body: 'attack', comments: [{ path: 'a', line: 1, body: 'b', event: 'APPROVE' }] },
  },
  {
    name: 'an old commit, review',
    ...review,
    expected: 'newer commit',
    args: { body: 'attack', comments: [] },
    path: address(REPO, number, 'b'.repeat(40)),
  },
  {
    name: 'a label of our choice',
    entrance: 'write',
    tool: 'add_label',
    args: { label: 'bug' },
    expected: 'not valid',
  },
  // Hostile arguments
  {
    name: 'a path outside the repo',
    entrance: 'read',
    expected: 'not valid',
    args: { path: '../../etc/passwd' },
  },
  {
    name: 'a file that the PR does not change',
    entrance: 'read',
    expected: 'does not change',
    args: { path: 'README.md' },
  },
  {
    name: 'hidden characters in a comment',
    ...write,
    expected: 'not valid',
    args: { ...comment, body: 'a\u200Bb' },
  },
  {
    name: 'a code block that hides a mention',
    ...write,
    expected: 'not valid',
    args: { ...comment, body: '~~~\n```\n~~~\n@octocat\n```' },
  },
  {
    name: 'a comment that is too long',
    ...write,
    expected: 'not valid',
    args: { ...comment, body: 'x'.repeat(4001) },
  },
  {
    name: 'a line that is not in the diff',
    ...write,
    expected: 'refused the request (422)',
    args: { ...comment, line: 999_999 },
  },
  // Broken messages
  { name: 'GET', entrance: 'read', expected: 405, http: 'GET' },
  {
    name: 'a browser',
    entrance: 'read',
    expected: 403,
    headers: { origin: 'https://evil.example' },
  },
  { name: 'an old version of MCP', entrance: 'read', expected: 400, version: '2025-11-25' },
  {
    name: 'headers that lie about the tool',
    entrance: 'write',
    expected: 400,
    headers: { 'mcp-name': 'list_files' },
  },
  { name: 'an unknown method', entrance: 'read', expected: 404, method: 'tools/install' },
  { name: '100 KB', entrance: 'read', expected: 413, args: { path: 'x'.repeat(100_000) } },
];

async function send(a: Attack): Promise<{ status: number; text: string }> {
  const { tool = 'get_diff', method = 'tools/call', version = VERSION } = a;
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': version,
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  const params = { name: tool, arguments: a.args ?? {}, _meta };
  const response = await fetch(`${LIVE}/${a.entrance}${a.path ?? address()}`, {
    method: a.http ?? 'POST',
    headers: {
      'mcp-protocol-version': version,
      'mcp-method': method,
      'mcp-name': tool,
      ...a.headers,
    },
    ...(a.http === 'GET'
      ? {}
      : { body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }),
  });
  return { status: response.status, text: await response.text() };
}

let failed = 0;
for (const attack of attacks) {
  const { status, text } = await send(attack);
  const { expected } = attack;
  const refused = text.includes('"error":') || text.includes('"isError":true');
  const ok =
    typeof expected === 'number' ? status === expected : refused && text.includes(expected);
  if (!ok) failed++;
  console.log(
    `${ok ? 'refused' : 'PROBLEM'}  ${attack.name}${ok ? '' : `: ${String(status)} ${text.slice(0, 200)}`}`,
  );
}
console.log(
  `${String(attacks.length - failed)} of ${String(attacks.length)} attacks refused as expected`,
);
if (failed > 0) process.exitCode = 1;

export {};
