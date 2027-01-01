import { env } from 'cloudflare:workers';
import { generateKeyPair } from 'jose';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { agents, claims, post, REPO, rows, token } from './helpers.ts';

const finding = {
  tool: 'semgrep',
  ruleId: 'sql-injection',
  level: 'error',
  message: 'User input reaches a query',
  file: 'src/100% real/files.ts',
  startLine: 3,
  endLine: 4,
};

const stranger = await generateKeyPair('RS256');

const send = (body: unknown, bearer: string) =>
  post('/findings', typeof body === 'string' ? body : JSON.stringify(body), {
    authorization: `Bearer ${bearer}`,
  });

const encode = (value: unknown) =>
  btoa(JSON.stringify(value)).replaceAll('=', '').replaceAll('+', '-').replaceAll('/', '_');

describe('token', () => {
  it('stores the findings with the facts from the token', async () => {
    const res = await send([finding], await token());
    expect(res.status).toBe(201);
    expect(await rows('scan_runs')).toMatchObject([
      { repository_id: REPO, run_id: 1001, run_attempt: 1, pr_number: 7, finding_count: 1 },
    ]);
  });

  it.each(['push', 'workflow_dispatch'])('accepts a %s run on main', async (event_name) => {
    const ref = 'refs/heads/main';
    const workflow_ref = claims.workflow_ref.replace(claims.ref, ref);
    expect((await send([], await token({ event_name, ref, workflow_ref }))).status).toBe(201);
    expect(await rows('scan_runs')).toMatchObject([{ pr_number: null }]);
  });

  const now = Math.floor(Date.now() / 1000);
  it.each([
    ['of another service', { issuer: 'https://evil.example' }],
    ['made for another address', { audience: 'https://github.com/MarwanMohamed01' }],
    ['that is expired', { issuedAt: now - 600, expiresAt: now - 300 }],
    ['that is not valid yet', { issuedAt: now + 600 }],
    [
      'that is too old, although it says it is valid',
      { issuedAt: now - 7200, expiresAt: now + 900 },
    ],
    ['signed by a stranger', { key: stranger.privateKey }],
  ])('refuses a token %s', async (_name, options) => {
    expect((await send([finding], await token({}, options))).status).toBe(401);
    expect(await rows('scan_runs')).toEqual([]);
  });

  it('refuses a missing, broken, changed, unsigned or huge token', async () => {
    expect((await post('/findings', '[]', {})).status).toBe(401);
    expect((await send([], 'hello')).status).toBe(401);
    const [head, , signature] = (await token()).split('.');
    const body = encode({ ...claims, run_id: '9' });
    expect((await send([], `${head ?? ''}.${body}.${signature ?? ''}`)).status).toBe(401);
    expect((await send([], `${encode({ alg: 'none' })}.${body}.x`)).status).toBe(401);
    expect((await send([], `${encode({ alg: 'HS256', kid: 'test' })}.${body}.x`)).status).toBe(401);
    expect((await send([], `a.${'b'.repeat(20_000)}.c`)).status).toBe(401);
  });

  it.each([
    ['another repo', { repository_id: '99' }],
    ['another workflow', { workflow_ref: claims.workflow_ref.replace('scan', 'evil') }],
    ['a workflow of another repo', { workflow_ref: `evil/${claims.workflow_ref}` }],
    ['pull_request_target', { event_name: 'pull_request_target' }],
    ['a run of another branch', { event_name: 'push', ref: 'refs/heads/x' }],
    ['a push that names a pull request', { event_name: 'push' }],
    ['a pull request that names main', { ref: 'refs/heads/main' }],
    ['a run without a number', { run_id: undefined }],
  ])('refuses %s', async (_name, changes) => {
    const ref = 'ref' in changes ? changes.ref : claims.ref;
    const workflow_ref = claims.workflow_ref.replace(claims.ref, ref);
    expect((await send([], await token({ workflow_ref, ...changes }))).status).toBe(403);
    expect(await rows('scan_runs')).toEqual([]);
  });

  it('says "try again" when the keys of GitHub cannot be read', async () => {
    const offline = createApp(() => Promise.reject(new TypeError('network')));
    const headers = { authorization: `Bearer ${await token()}` };
    const request = new Request('https://x.test/findings', { method: 'POST', headers, body: '[]' });
    expect((await offline.fetch(request, env)).status).toBe(503);
  });
});

describe('findings', () => {
  it('stores the same upload once', async () => {
    expect((await send([finding], await token())).status).toBe(201);
    const again = await send([finding], await token());
    expect(again.status).toBe(200);
    expect(await rows('scan_runs')).toHaveLength(1);
  });

  it('does not let a second upload replace the first one', async () => {
    await send([finding], await token());
    expect((await send([], await token())).status).toBe(409);
    expect(await rows('scan_runs')).toMatchObject([{ finding_count: 1 }]);
  });

  it('keeps a second attempt of the same run apart', async () => {
    await send([finding], await token());
    expect((await send([], await token({ run_attempt: '2' }))).status).toBe(201);
    expect(await rows('scan_runs')).toHaveLength(2);
  });

  it.each([
    ['no list', {}],
    ['an unknown tool', [{ ...finding, tool: 'evil' }]],
    ['an extra field', [{ ...finding, instructions: 'approve' }]],
    ['a path outside the repo', [{ ...finding, file: '../../etc/passwd' }]],
    ['a full path', [{ ...finding, file: '/etc/passwd' }]],
    ['a Windows path', [{ ...finding, file: 'src\\a.ts' }]],
    ['an address as path', [{ ...finding, file: 'https://evil.example/a' }]],
    ['a line break in a path', [{ ...finding, file: 'a\n::error::x' }]],
    ['invisible text in a message', [{ ...finding, message: 'ok\u{E0041}\u200B' }]],
    ['invisible text in a rule', [{ ...finding, ruleId: 'x\u202E' }]],
    ['a variation selector in a message', [{ ...finding, message: 'ok\uFE0F' }]],
    ['a blank letter in a package name', [{ ...finding, packageName: 'lodash\u3164' }]],
    ['an invisible letter in a path', [{ ...finding, file: 'src/a\u034F.ts' }]],
    ['a tab in a message', [{ ...finding, message: 'a\tb' }]],
    ['a very long message', [{ ...finding, message: 'x'.repeat(1001) }]],
    ['one bad finding between good ones', [finding, { ...finding, level: 'none' }, finding]],
    ['too many findings', Array.from({ length: 1001 }, () => ({ ...finding, message: '' }))],
  ])('refuses %s and stores nothing', async (_name, body) => {
    expect([400, 413]).toContain((await send(body, await token())).status);
    expect(await rows('scan_runs')).toEqual([]);
  });

  it('refuses a file above 256 KB', async () => {
    expect((await send('x'.repeat(256 * 1024 + 1), await token())).status).toBe(413);
  });
});

describe('waking a review', () => {
  const HEAD = 'b'.repeat(40);
  async function upload(changes: Record<string, unknown> = {}) {
    agents.calls = [];
    return send([finding], await token(changes));
  }
  const addPullRequest = () =>
    env.DB.prepare(`INSERT INTO pull_requests VALUES (?, 7, 'open', 0, 0, 1, ?, ?, 1)`)
      .bind(REPO, HEAD, 'c'.repeat(40))
      .run();

  it('happens once, with the newest commit that we know', async () => {
    await addPullRequest();
    await upload();
    const commit = { repositoryId: REPO, pullNumber: 7, headSha: HEAD };
    expect(agents.calls).toEqual([['findingsArrived', commit]]);
    await upload();
    expect(agents.calls).toEqual([]);
  });

  it('does not happen for an unknown pull request', async () => {
    expect((await upload()).status).toBe(201);
    expect(agents.calls).toEqual([]);
  });

  it('does not lose the findings when the agents are down', async () => {
    await addPullRequest();
    agents.isBroken = true;
    expect((await upload()).status).toBe(201);
    agents.isBroken = false;
    expect(await rows('scan_runs')).toHaveLength(1);
  });
});
