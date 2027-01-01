import { readFileSync } from 'node:fs';
import type { Finding } from '@codewarden/findings';
import { format, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';
import type { AnswerKey, Judgements } from './measurement.ts';
import {
  type Comment,
  type Opinion,
  scoreReview,
  scoreScanners,
  toReviewMarkdown,
} from './review-measurement.ts';
import { scoreSystems } from './sample-review.ts';

const planted = { title: 't', severity: 'high', expectedTools: [] };
const key: AnswerKey = {
  commit: 'abc',
  planted: [
    { ...planted, id: 'P1', category: 'xss', file: 'a.ts', startLine: 5, endLine: 6 },
    { ...planted, id: 'P2', category: 'logic', file: 'a.ts', startLine: 20, endLine: 20 },
  ],
  decoys: [{ id: 'S1', category: 'xss', file: 'b.ts', startLine: 1, endLine: 1 }],
};
const comment = (kind: string, file: string, line: number): Comment => ({
  kind,
  places: [{ file, startLine: line, endLine: line }],
});
const score = (comments: Comment[], opinion?: Opinion) => scoreReview(key, comments, () => opinion);

describe('scoreReview', () => {
  it('counts a problem once and its repeats apart', () => {
    const comments = [comment('xss', 'a.ts', 5), comment('xss', 'a.ts', 6)];
    expect(score(comments)).toMatchObject({
      comments: 2,
      real: 2,
      repeats: 1,
      planted: new Set(['P1']),
    });
  });

  it('counts two different problems in one file as no repeat', () => {
    const comments = [comment('xss', 'a.ts', 5), comment('logic', 'a.ts', 20)];
    expect(score(comments)).toMatchObject({ real: 2, repeats: 0, planted: new Set(['P1', 'P2']) });
  });

  it('counts a safe look-alike as a false alarm, whatever the opinion is', () => {
    expect(score([comment('xss', 'b.ts', 1)], { verdict: 'real', topic: 'x' })).toMatchObject({
      real: 0,
      falseAlarms: 1,
    });
  });

  it('counts a comment that names a real and a safe place as a false alarm', () => {
    const both = {
      kind: 'xss',
      places: [comment('xss', 'a.ts', 5), comment('xss', 'b.ts', 1)].flatMap((c) => c.places),
    };
    expect(score([both])).toMatchObject({ real: 0, falseAlarms: 1, planted: new Set(['P1']) });
  });

  it('uses the opinion for everything that is not in the key', () => {
    const two = [comment('tls', 'c.ts', 1), comment('tls', 'd.ts', 9)];
    expect(score(two, { verdict: 'real', topic: 'x' })).toMatchObject({
      real: 2,
      repeats: 1,
      planted: new Set(),
    });
    expect(score(two, { verdict: 'false alarm', topic: 'x' }).falseAlarms).toBe(2);
    expect(score(two, { verdict: 'remark', topic: 'x' })).toMatchObject({ real: 0, remarks: 2 });
  });

  it('gives no credit for another kind or line, and names every comment without a judgement', () => {
    expect(() => score([comment('tls', 'a.ts', 5), comment('xss', 'a.ts', 7)])).toThrow(
      'Not judged yet: tls at a.ts:5, xss at a.ts:7',
    );
  });
});

const read = (name: string) =>
  readFileSync(new URL(`../benchmarks/sample/${name}`, import.meta.url), 'utf8');
const realKey = JSON.parse(read('answer-key.json')) as AnswerKey;
const judgements = JSON.parse(read('judgements.json')) as Judgements;
const findings = JSON.parse(read('findings.json')) as Finding[];

describe('the scanners alone', () => {
  it('are the 8 tools that upload their findings, without Sonar', () => {
    const scanners = scoreScanners(realKey, judgements, findings);
    expect(scanners.comments).toBe(127);
    expect(scanners.real + scanners.falseAlarms + scanners.remarks).toBe(127);
    expect(scanners.planted.size).toBe(23);
  });
});

it('REVIEW_MEASUREMENT.md is up to date (run "npm run measure")', async () => {
  const options = (await resolveConfig('benchmarks/sample/REVIEW_MEASUREMENT.md')) ?? {};
  const expected = await format(toReviewMarkdown(realKey, await scoreSystems()), {
    ...options,
    parser: 'markdown',
  });
  expect(read('REVIEW_MEASUREMENT.md').replaceAll('\r\n', '\n')).toBe(expected);
});
