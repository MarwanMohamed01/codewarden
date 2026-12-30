import { readFileSync } from 'node:fs';
import type { Finding } from '@codewarden/findings';
import { format, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';
import { type AnswerKey, type Judgements, measure, toMarkdown } from './measurement.ts';

const place = { file: 'a.ts', startLine: 5, endLine: 6 };
const key: AnswerKey = {
  commit: 'abc',
  planted: [
    { ...place, id: 'P1', category: 'xss', title: 't', severity: 'high', expectedTools: [] },
    {
      ...place,
      id: 'P2',
      category: 'secret',
      commit: 'c'.repeat(40),
      title: 't',
      severity: 'high',
      expectedTools: [],
    },
  ],
  decoys: [{ id: 'S1', category: 'xss', file: 'b.ts', startLine: 1, endLine: 1 }],
};
const judgements: Judgements = {
  rules: { semgrep: { xss: 'xss', secret: 'secret' } },
  unplanned: [{ tool: 'semgrep', ruleId: 'style', verdict: 'remark', why: '' }],
};
const finding = (change: Partial<Finding>): Finding => ({
  tool: 'semgrep',
  ruleId: 'xss',
  level: 'error',
  message: '',
  file: 'a.ts',
  startLine: 6,
  endLine: 9,
  ...change,
});
const score = (change: Partial<Finding>) => measure(key, judgements, [finding(change)])[0];

describe('measure', () => {
  it('counts the same kind of problem on the same lines', () => {
    expect([...(score({})?.planted ?? [])]).toEqual(['P1']);
  });

  it('gives no credit for another kind of problem on the same lines', () => {
    expect(score({ ruleId: 'style' })).toMatchObject({ real: 0, remarks: 1, planted: new Set() });
  });

  it('counts a report on a safe look-alike as a false alarm', () => {
    expect(score({ file: 'b.ts', startLine: 1, endLine: 1 })?.falseAlarms).toBe(1);
  });

  it('finds an old secret only in the right commit', () => {
    expect(score({ ruleId: 'secret', commit: 'c'.repeat(40) })?.planted.size).toBe(1);
    expect(() => score({ ruleId: 'secret', commit: 'd'.repeat(40) })).toThrow('Not judged yet');
  });

  it('stops at a report that nobody has judged', () => {
    expect(() => score({ startLine: 7 })).toThrow('Not judged yet: semgrep xss at a.ts:7');
  });
});

it('MEASUREMENT.md is up to date (run "npm run measure")', async () => {
  const read = (name: string) =>
    readFileSync(new URL(`../benchmarks/sample/${name}`, import.meta.url), 'utf8');
  const realKey = JSON.parse(read('answer-key.json')) as AnswerKey;
  const scores = measure(
    realKey,
    JSON.parse(read('judgements.json')) as Judgements,
    JSON.parse(read('findings.json')) as Finding[],
  );
  const options = (await resolveConfig('benchmarks/sample/MEASUREMENT.md')) ?? {};
  const expected = await format(toMarkdown(realKey, scores), { ...options, parser: 'markdown' });
  expect(read('MEASUREMENT.md').replaceAll('\r\n', '\n')).toBe(expected);
});
