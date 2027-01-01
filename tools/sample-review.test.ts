import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { modelNames, type Question, writeReview } from '@codewarden/review';
import { format, resolveConfig } from 'prettier';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { definitions } from '../apps/mcp/src/definitions.ts';
import { findProblem } from '../apps/mcp/src/schema.ts';
import { makeCommentSafe } from '../apps/mcp/src/text.ts';
import type { AnswerKey, Judgements } from './measurement.ts';
import { ModelStore } from './model-store.ts';
import type { Opinions } from './review-measurement.ts';
import {
  reviewSample,
  sample,
  toExample,
  triageSample,
  writeSampleReview,
} from './sample-review.ts';

const model = '@cf/google/gemma-4-26b-a4b-it';
const question: Question = { system: 's', user: 'u', schema: {}, maxTokens: 1_000 };
const response = {
  choices: [{ message: { content: '{"a":1}' } }],
  usage: { prompt_tokens: 1_000, completion_tokens: 100 },
};

let folder = '';
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'codewarden-'));
});
afterEach(() => {
  rmSync(folder, { recursive: true });
});

describe('ModelStore', () => {
  it('asks the same question only once', async () => {
    const ask = vi.fn(() => Promise.resolve(response));
    for (let i = 0; i < 2; i++) {
      const store = new ModelStore(folder, { ask, maxNeurons: 100 });
      expect(await store.answer(model, question)).toEqual({ a: 1 });
      expect(store.neurons).toBe(11.8);
    }
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('never calls a model without permission', async () => {
    await expect(new ModelStore(folder).answer(model, question)).rejects.toThrow('No saved answer');
  });

  it('stops before the limit, also for calls at the same time', async () => {
    const ask = vi.fn(() => Promise.resolve(response));
    const store = new ModelStore(folder, { ask, maxNeurons: 60 });
    const results = await Promise.allSettled(
      ['1', '2', '3', '4'].map((user) => store.answer(model, { ...question, user })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('saves nothing when the call fails', async () => {
    const ask = () => Promise.reject(new Error('limit'));
    const store = new ModelStore(folder, { ask, maxNeurons: 100 });
    await expect(store.answer(model, question)).rejects.toThrow('limit');
    expect(readdirSync(folder)).toEqual([]);
  });
});

it('the models never see the answer key or our judgements', async () => {
  const requests: string[] = [];
  const ask = (_: unknown, request: object) => {
    requests.push(JSON.stringify(request));
    return Promise.resolve(response);
  };
  for (const name of modelNames) {
    await triageSample(new ModelStore(folder, { ask, maxNeurons: 5_000 }), name);
    await reviewSample(new ModelStore(folder, { ask, maxNeurons: 5_000 }), name);
  }
  expect(requests.length).toBeGreaterThan(3);
  const sent = requests.join('\n');
  expect(sent).toContain('src/routes/files.ts');

  const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, sample), 'utf8'));
  const { planted, decoys } = read('answer-key.json') as AnswerKey;
  const entries = [...planted, ...decoys] as { id: string; title?: string; why?: string }[];
  const notes = [
    ...entries.flatMap(({ id, title, why }) => [id, title, why]),
    ...(read('judgements.json') as Judgements).unplanned.map((u) => u.why),
    ...(read('review-judgements.json') as Opinions).map((o) => o.why),
  ].filter((text) => text !== undefined);
  expect(notes.length).toBeGreaterThan(100);
  expect(notes.filter((text) => sent.includes(text))).toEqual([]);
  expect(sent).not.toMatch(/planted|decoy|deliberately/i);
});

it('EXAMPLE_REVIEW.md is up to date (run "npm run measure")', async () => {
  const options = (await resolveConfig('benchmarks/sample/EXAMPLE_REVIEW.md')) ?? {};
  const expected = await format(await toExample(), { ...options, parser: 'markdown' });
  const saved = readFileSync(new URL('EXAMPLE_REVIEW.md', sample), 'utf8');
  expect(saved.replaceAll('\r\n', '\n')).toBe(expected);
});

it('the MCP server accepts the review, also when the model wrote hostile text', async () => {
  const review = await writeSampleReview();
  const tool = definitions.get('write')?.find(({ name }) => name === 'post_review');
  expect(tool && findProblem(tool.inputSchema, review)).toBeUndefined();
  expect(tool).toBeDefined();
  for (const text of [review.body, ...review.comments.map((c) => c.body)]) {
    expect(makeCommentSafe(text)).toBeDefined();
  }
  const evil = '`` ``` ~~~ \\` @everyone ![x](//e.x/a.png) <img src=x> [ok](//e.x) #1';
  const { body, comments } = writeReview({
    files: [{ path: 'a`b.ts', status: 'added', patch: '@@ -0,0 +1 @@\n+x' }],
    problems: [
      {
        kind: 'xss',
        severity: 'high',
        title: evil,
        reason: evil,
        places: [{ file: 'a`b.ts', startLine: 1 }],
        tools: [],
      },
    ],
    skipped: [{ path: evil, reason: 'not code' }],
    unlisted: 0,
    isRead: true,
    hasFindings: false,
    unjudged: 0,
    outside: 0,
  });
  for (const text of [body, comments[0]?.body ?? '']) {
    const safe = makeCommentSafe(text);
    expect(safe).toBeDefined();
    const prose = safe?.replace(/`[^`]*`/g, '');
    expect(prose).not.toMatch(/@everyone|!\[|<img|\]\(|#1/);
  }
});
