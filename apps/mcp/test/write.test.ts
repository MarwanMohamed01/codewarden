import { connect, pins, type ToolResult } from '@codewarden/github-tools';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Env } from '../src/env.ts';
import { FakeGitHub, HEAD, REPO, target } from './fake-github.ts';

let github: FakeGitHub;
beforeEach(() => {
  github = new FakeGitHub();
});

async function call(
  tool: string,
  args = {},
  changes: Partial<Env> = {},
  use = target,
): Promise<ToolResult> {
  return (await connect(github.server('write', changes), use, pins.write)).call(tool, args);
}
const comment = { path: 'src/app.ts', line: 1, side: 'RIGHT', body: 'Look here' };
const post = (changes = {}, settings: Partial<Env> = {}) =>
  call('post_review_comment', { ...comment, ...changes }, settings);
const label = (name = 'codewarden: reviewed') => call('add_label', { label: name });
const posts = () => github.requests.filter((r) => r.startsWith('POST') && !r.includes('/app/'));
const makeOld = () =>
  env.NOTES.prepare('UPDATE comments SET claimed_at = claimed_at - 120000').run();

describe('the off switch', () => {
  it.each(['false', '', 'TRUE', '1'])('%j means off, and no token is made', async (value) => {
    expect(await post({}, { WRITES_ENABLED: value })).toEqual({
      ok: false,
      error: 'Writing is switched off',
    });
    expect(github.requests).toEqual([]);
  });
});

describe('post_review_comment', () => {
  it('comments on the reviewed commit, with a token for one repo', async () => {
    expect(await post()).toEqual({ ok: true, value: { result: 'posted', commentId: 100 } });
    expect(github.comments[0]).toMatchObject({
      path: 'src/app.ts',
      line: 1,
      side: 'RIGHT',
      commit_id: HEAD,
      body: expect.stringMatching(/^Look here\n\n<!-- codewarden:[0-9a-f]{64} -->$/) as string,
    });
    expect(github.tokenRequests).toEqual([
      { repository_ids: [REPO], permissions: { pull_requests: 'write' } },
    ]);
  });

  it('posts once when the call is repeated, also with another text', async () => {
    await post();
    expect(await post()).toMatchObject({ value: { result: 'duplicate', commentId: 100 } });
    expect(await post({ body: 'New' })).toMatchObject({ value: { result: 'duplicate' } });
    expect(github.comments).toHaveLength(1);
  });

  it('posts once when five calls come at the same time', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => post()));
    expect(github.comments).toHaveLength(1);
    expect(results.filter((r) => r.ok)).not.toHaveLength(0);
  });

  it('finds its comment again when the answer of GitHub was lost', async () => {
    github.loseAnswer = true;
    expect(await post()).toMatchObject({ ok: false });
    github.loseAnswer = false;
    expect(await post()).toMatchObject({ ok: false, retryAfterSeconds: 60 });
    await makeOld();
    expect(await post()).toMatchObject({ value: { result: 'duplicate', commentId: 100 } });
    expect(github.comments).toHaveLength(1);
  });

  it('tries again when GitHub never got it, even if a stranger copied the mark', async () => {
    github.trouble = (method, path) =>
      method === 'POST' && path.endsWith('/comments')
        ? new Response('', { status: 502 })
        : undefined;
    await post();
    github.trouble = () => undefined;
    await makeOld();
    const { id } = (await env.NOTES.prepare('SELECT id FROM comments').first<{ id: string }>()) ?? {
      id: '',
    };
    const body = `<!-- codewarden:${id} -->`;
    github.comments.push({ ...comment, id: 1, body, commit_id: HEAD, user: { login: 'stranger' } });
    expect(await post()).toMatchObject({ value: { result: 'posted' } });
  });

  it('frees the place when GitHub says no', async () => {
    github.trouble = (method, path) =>
      method === 'POST' && path.endsWith('/comments')
        ? new Response('', { status: 422 })
        : undefined;
    expect(await post({ line: 999 })).toMatchObject({ ok: false });
    github.trouble = () => undefined;
    expect(await post({ line: 999 })).toMatchObject({ value: { result: 'posted' } });
  });

  it('stops after 10 comments for a commit, also at the same time', async () => {
    await Promise.all(Array.from({ length: 14 }, (_, i) => post({ line: i + 1 })));
    expect(github.comments).toHaveLength(10);
    expect(await post({ line: 50 })).toMatchObject({
      error: 'The limit of comments for this pull request is reached',
    });
  });

  it('stops after 30 comments for a pull request', async () => {
    for (const c of ['b', 'c', 'd', 'e']) {
      const headSha = c.repeat(40);
      github.pull.head.sha = headSha;
      await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          call('post_review_comment', { ...comment, line: i + 1 }, {}, { ...target, headSha }),
        ),
      );
    }
    expect(github.comments).toHaveLength(30);
  });
});

const note = { path: 'src/app.ts', line: 1, body: 'Look here' };
const review = (changes = {}, settings: Partial<Env> = {}) =>
  call('post_review', { body: 'Summary', comments: [note], ...changes }, settings);

describe('post_review', () => {
  it('posts one review that is only a comment', async () => {
    expect(await review()).toEqual({ ok: true, value: { result: 'posted', reviewId: 500 } });
    expect(github.reviews[0]).toEqual({
      id: 500,
      user: { login: 'codewarden-marwan[bot]' },
      commit_id: HEAD,
      event: 'COMMENT',
      body: expect.stringMatching(/^Summary\n\n<!-- codewarden:[0-9a-f]{64} -->$/) as string,
      comments: [{ path: 'src/app.ts', line: 1, side: 'RIGHT', body: 'Look here' }],
    });
    expect(posts()).toHaveLength(1);
  });

  it('works without line comments', async () => {
    expect(await review({ comments: [] })).toMatchObject({ value: { result: 'posted' } });
  });

  it('makes the summary and every comment harmless', async () => {
    const evil = '@octocat ![x](https://evil.example/?a) <img src=x> #1';
    await review({ body: evil, comments: [{ ...note, body: evil }] });
    const sent = JSON.stringify(github.reviews[0]);
    expect(sent).not.toMatch(/@octocat|!\[|\]\(|<img|#1/);
  });

  it('posts once for a commit, also with another text or five times at once', async () => {
    await Promise.all(Array.from({ length: 5 }, () => review()));
    expect(await review({ body: 'New', comments: [] })).toMatchObject({
      value: { result: 'duplicate', reviewId: 500 },
    });
    expect(github.reviews).toHaveLength(1);
  });

  it('posts again for a new commit', async () => {
    await review();
    const headSha = 'b'.repeat(40);
    github.pull.head.sha = headSha;
    const again = await call(
      'post_review',
      { body: 'S', comments: [] },
      {},
      { ...target, headSha },
    );
    expect(again).toMatchObject({ value: { result: 'posted', reviewId: 501 } });
  });

  it('finds its review again when the answer of GitHub was lost, also on page 2', async () => {
    const other = { id: 1, body: 'x', user: { login: 'somebody' } };
    github.reviews = Array.from({ length: 120 }, () => other);
    github.loseAnswer = true;
    expect(await review()).toMatchObject({ ok: false });
    github.loseAnswer = false;
    expect(await review()).toMatchObject({ ok: false, retryAfterSeconds: 60 });
    await makeOld();
    expect(await review()).toMatchObject({ value: { result: 'duplicate', reviewId: 620 } });
    expect(github.reviews).toHaveLength(121);
  });

  it('does not take the review of a stranger for its own', async () => {
    github.loseAnswer = true;
    await review();
    github.loseAnswer = false;
    await makeOld();
    for (const r of github.reviews) r.user.login = 'stranger';
    expect(await review()).toMatchObject({ value: { result: 'posted' } });
  });

  it('can be tried again without comments when GitHub refuses a line', async () => {
    github.trouble = (method, path) =>
      method === 'POST' && path.endsWith('/reviews')
        ? new Response('', { status: 422 })
        : undefined;
    expect(await review()).toMatchObject({ error: 'GitHub refused the request (422)' });
    github.trouble = () => undefined;
    expect(await review({ comments: [] })).toMatchObject({ value: { result: 'posted' } });
  });

  it('accepts the largest review', async () => {
    const comments = Array.from({ length: 10 }, (_, i) => ({
      ...note,
      line: i + 1,
      body: '\u4e2d'.repeat(600),
    }));
    expect(await review({ body: '\u4e2d'.repeat(20_000), comments })).toMatchObject({ ok: true });
  });

  it.each<[string, object]>([
    ['approval', { event: 'APPROVE' }],
    ['a request for changes', { event: 'REQUEST_CHANGES' }],
    ['approval inside a comment', { comments: [{ ...note, event: 'APPROVE' }] }],
    ['the old side', { comments: [{ ...note, side: 'LEFT' }] }],
    ['another commit', { commit_id: 'b'.repeat(40) }],
    ['11 comments', { comments: Array.from({ length: 11 }, (_, i) => ({ ...note, line: i + 1 })) }],
    ['two comments for one line', { comments: [note, note] }],
    ['comments that are no list', { comments: { 0: note, length: 1 } }],
    ['a comment that is no object', { comments: ['x'] }],
    ['a missing list', { comments: undefined }],
    ['a comment without a line', { comments: [{ path: 'a', body: 'b' }] }],
    ['line 0', { comments: [{ ...note, line: 0 }] }],
    ['a path outside the repo', { comments: [{ ...note, path: '../x' }] }],
    ['a hidden character in a path', { comments: [{ ...note, path: 'a\u200Bb' }] }],
    ['a hidden character in a comment', { comments: [{ ...note, body: 'a\u200Bb' }] }],
    ['a hidden character in the summary', { body: 'a\u200Bb' }],
    ['an open code block', { body: '```\n@octocat' }],
    ['an empty summary', { body: ' ' }],
    ['a summary that is too long', { body: 'x'.repeat(20_001) }],
    ['a summary that grows too long', { body: '@'.repeat(20_000) }],
    ['a comment that is too long', { comments: [{ ...note, body: 'x'.repeat(2_001) }] }],
  ])('refuses %s', async (_, changes) => {
    expect(await review(changes)).toMatchObject({ ok: false });
    expect(posts()).toEqual([]);
  });

  it('is off when writing is off', async () => {
    expect(await review({}, { WRITES_ENABLED: 'false' })).toMatchObject({
      error: 'Writing is switched off',
    });
    expect(github.requests).toEqual([]);
  });
});

describe('add_label', () => {
  it('adds a label once', async () => {
    expect(await label()).toEqual({ ok: true, value: { result: 'added' } });
    expect(await label()).toEqual({ ok: true, value: { result: 'duplicate' } });
    expect(posts()).toHaveLength(1);
  });

  it('never creates a label that the repo does not have', async () => {
    expect(await label('codewarden: needs attention')).toMatchObject({ ok: false });
    expect(posts()).toEqual([]);
  });

  it.each(['bug', 'codewarden: reviewed ', '../merge', ''])('refuses %j', async (name) => {
    expect(await label(name)).toMatchObject({ ok: false });
    expect(github.requests).toEqual([]);
  });
});

describe('all tools', () => {
  it.each<[string, () => void]>([
    ['has a newer commit', () => (github.pull.head.sha = 'b'.repeat(40))],
    ['is closed', () => (github.pull.state = 'closed')],
    ['is in another repo', () => (github.pull.base.repo.id = 5)],
    ['comes from a fork', () => (github.pull.head.repo = { id: 5 })],
    ['comes from a deleted fork', () => (github.pull.head.repo = null)],
  ])('write nothing when the pull request %s', async (_, change) => {
    change();
    expect(await post()).toMatchObject({ ok: false });
    expect(await review()).toMatchObject({ ok: false });
    expect(await label()).toMatchObject({ ok: false });
    expect(posts()).toEqual([]);
  });

  it.each([
    { line: 0 },
    { line: 1.5 },
    { line: '1' },
    { side: 'right' },
    { path: '../x' },
    { path: 'a\u200Bb' },
    { body: '' },
    { body: '   ' },
    { body: 'x'.repeat(4001) },
    { body: 'hidden\u200B' },
    { body: '```\nnot closed' },
    { commit_id: 'b'.repeat(40) },
    { event: 'APPROVE' },
    { pullNumber: 8 },
    { __proto__x: 1 },
  ])('refuse the arguments %j', async (changes) => {
    expect(await post(changes)).toMatchObject({ ok: false });
    expect(posts()).toEqual([]);
  });
});
