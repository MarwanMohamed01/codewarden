import { createExecutionContext, introspectWorkflowInstance } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { target } from '../../mcp/test/fake-github.ts';
import type { Env } from '../src/env.ts';
import main, { Door } from '../src/index.ts';
import { reserve, settle, startReview } from '../src/limits.ts';

const id = `${String(target.repositoryId)}-7-${target.headSha}`;
const sha = (i: number) => String(i).repeat(40).slice(0, 40);
const now = Date.parse('2027-01-02T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

describe('the real Workflow engine', () => {
  it('starts a commit once, waits, is woken up and ends', async () => {
    await using instance = await introspectWorkflowInstance(env.REVIEW, id);
    await instance.modify(async (m) => {
      await m.disableSleeps();
      await m.mockStepResult({ name: 'read the diff' }, { files: [], omitted: [], totalFiles: 0 });
      await m.mockStepResult({ name: 'look for findings 1' }, { wait: 600_000 });
      await m.mockStepResult({ name: 'look for findings 2' }, { findings: [] });
      await m.mockStepResult({ name: 'post the review' }, { result: 'posted' });
    });
    const door = new Door(createExecutionContext(), env);
    expect(await door.start(target)).toBe('started');
    expect(await door.start(target)).toBe('known');
    await door.findingsArrived(target);
    await instance.waitForStatus('complete');
    expect(await instance.getOutput()).toBe('posted');
    expect(await env.DB.prepare('SELECT state FROM reviews').first('state')).toBe('posted');
  });
});

describe('the door', () => {
  it('starts nothing when reviews are off', async () => {
    const use = { ...(env as unknown as Env), REVIEWS_ENABLED: 'false' };
    expect(await new Door(createExecutionContext(), use).start(target)).toBe('off');
    expect((await env.DB.prepare('SELECT * FROM reviews').all()).results).toEqual([]);
  });

  it('can start again when the Workflow could not be created', async () => {
    const REVIEW = { create: () => Promise.reject(new Error('down')) } as unknown as Env['REVIEW'];
    const broken = new Door(createExecutionContext(), { ...(env as unknown as Env), REVIEW });
    await expect(broken.start(target)).rejects.toThrow('down');
    expect(await startReview(env.DB, target, now)).toBe('started');
  });

  it('is the only entrance', () => {
    expect(main.fetch().status).toBe(404);
  });
});

describe('startReview', () => {
  const start = (headSha: string, time = now) => startReview(env.DB, { ...target, headSha }, time);

  it('starts once when five calls come at the same time', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => start(sha(1))));
    expect(results.filter((r) => r === 'started')).toHaveLength(1);
  });

  it('allows 5 reviews a day for a pull request, also at the same time', async () => {
    const results = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((i) => start(sha(i))));
    expect(results.filter((r) => r === 'started')).toHaveLength(5);
    expect(await start(sha(8))).toBe('limit');
    expect(await startReview(env.DB, { ...target, pullNumber: 8 }, now)).toBe('started');
    expect(await start(sha(8), now + DAY)).toBe('started');
  });
});

describe('reserve', () => {
  const take = (most: number, headSha = sha(1), time = now) =>
    reserve(env.DB, { ...target, headSha }, most, time);

  it('stops at 12 calls for a commit, also at the same time', async () => {
    const ids = await Promise.all(Array.from({ length: 20 }, () => take(1)));
    expect(ids.filter((i) => i !== undefined)).toHaveLength(12);
  });

  it('stops at 1,000 Neurons for a commit, and counts the real price later', async () => {
    const first = await take(600);
    expect(await take(600)).toBeUndefined();
    await settle(env.DB, first ?? '', 100);
    expect(await take(600)).toBeDefined();
  });

  it('stops at 3,000 Neurons a day for everybody, until the next day', async () => {
    for (const i of [1, 2, 3]) expect(await take(950, sha(i))).toBeDefined();
    expect(await take(200, sha(4))).toBeUndefined();
    expect(await take(200, sha(4), now + DAY)).toBeDefined();
  });
});
