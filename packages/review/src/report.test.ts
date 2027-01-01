import { describe, expect, it } from 'vitest';
import type { ChangedFile } from './diff.ts';
import { type ReviewInput, writeReview } from './report.ts';
import type { Problem } from './triage.ts';

const lines = Array.from({ length: 50 }, () => '+x').join('\n');
const files: ChangedFile[] = ['a.ts', 'b.ts'].map((path) => ({
  path,
  status: 'modified',
  patch: `@@ -0,0 +1,50 @@\n${lines}`,
}));
const problem = (change: Partial<Problem> = {}, startLine = 1): Problem => ({
  kind: 'xss',
  severity: 'high',
  title: 'bad thing',
  reason: 'It breaks.',
  places: [{ file: 'a.ts', startLine, endLine: startLine }],
  tools: [],
  ...change,
});
const write = (change: Partial<ReviewInput> = {}) =>
  writeReview({
    files,
    problems: [],
    skipped: [],
    unlisted: 0,
    isRead: true,
    hasFindings: true,
    unjudged: 0,
    outside: 0,
    ...change,
  });

describe('line comments', () => {
  it('are only for important problems, and the text then only points at them', () => {
    const { body, comments } = write({
      problems: [
        problem({ severity: 'medium', title: 'small', reason: 'Later.' }, 3),
        problem({}, 7),
      ],
    });
    expect(comments).toEqual([
      { path: 'a.ts', line: 7, body: '**High**: Bad thing\n\nIt breaks.\n\nFound by AI.' },
    ]);
    expect(body).toContain('- **High**: Bad thing (line 7). See the comment in the code.');
    expect(body).toContain('- **Medium**: Small (line 3). Later. Found by AI.');
    expect(body.indexOf('Bad thing')).toBeLessThan(body.indexOf('Small'));
  });

  it('are at most ten, one for each line, and the others are in the text', () => {
    const many = Array.from({ length: 15 }, (_, i) => problem({ title: `t${String(i)}` }, i + 1));
    expect(write({ problems: many }).comments).toHaveLength(10);
    const same = write({ problems: [problem(), problem({ reason: 'Second reason.' })] });
    expect(same.comments).toHaveLength(1);
    expect(same.body).toContain('Second reason.');
  });

  it('point only at lines that GitHub knows', () => {
    const far = problem({ places: [{ file: 'a.ts', startLine: 49, endLine: 60 }] });
    expect(write({ problems: [far] }).comments[0]?.line).toBe(49);
    const outside = [
      problem({}, 51),
      problem({ places: [{ file: 'c.ts', startLine: 1 }] }),
      problem({ places: [{ file: 'a.ts' }] }),
    ];
    expect(write({ problems: outside })).toMatchObject({
      comments: [],
      body: expect.stringContaining('It breaks.') as string,
    });
  });
});

describe('the text', () => {
  it('never says that the change is good', () => {
    const { body, comments } = write();
    expect(comments).toEqual([]);
    expect(body).toContain('That does not mean that there are none.');
    expect(body).toContain('a human must decide');
    expect(body).not.toMatch(/\bsafe\b|approve|looks good|lgtm/i);
  });

  it('says it when the AI read nothing', () => {
    const { body } = write({ isRead: false });
    expect(body).toContain('**The AI did not read this change.**');
    expect(body).not.toContain('No problems');
  });

  it('joins lines that overlap and shortens a long list of places', () => {
    const at = (startLine: number, endLine: number, file = 'a.ts') => ({
      file,
      startLine,
      endLine,
    });
    const text = (p: Partial<Problem>) =>
      write({ problems: [problem({ severity: 'low', ...p })] }).body;
    expect(text({ places: [at(2, 27), at(1, 2), at(40, 40)] })).toContain('(lines 1-27, line 40)');
    const places = Array.from({ length: 9 }, (_, i) =>
      at(i * 3 + 1, i * 3 + 1, i % 2 ? 'a.ts' : 'b.ts'),
    );
    const wide = text({ places });
    expect(wide).toContain('### Several files');
    expect(wide).toContain('(`b.ts` line 1, `b.ts` line 7, ');
    expect(wide).toContain('and 4 more places)');
  });

  it('tells what nobody looked at', () => {
    const { body } = write({
      hasFindings: false,
      unjudged: 2,
      unlisted: 3,
      outside: 1,
      skipped: [
        { path: 'x.lock', reason: 'generated' },
        { path: 'y.ts', reason: 'no budget' },
        { path: 'y.ts', reason: 'no budget' },
        { path: 'z.ts', reason: 'no answer' },
      ],
    });
    expect(body.slice(body.indexOf('### Limits'))).toBe(`### Limits of this review

- **The results of the scanners are missing.**
- 2 groups of scanner warnings got no answer from the AI.
- A limit was reached: \`y.ts\`.
- The AI gave no usable answer: \`z.ts\`.
- Generated files: \`x.lock\`.
- 3 more changed files could not be listed.
- The scanners also have 1 warning about code that this pull request does not change.`);
  });

  it('stays short for a flood, and still tells what is missing', () => {
    const { body } = write({
      problems: Array.from({ length: 500 }, (_, i) => problem({ reason: 'y'.repeat(400) }, i + 1)),
      skipped: Array.from({ length: 500 }, (_, i) => ({
        path: `${String(i)}${'p'.repeat(900)}`,
        reason: 'no diff' as const,
      })),
    });
    expect(body.length).toBeLessThanOrEqual(20_000);
    expect(body).toMatch(/\d+ more problems did not fit into this review\./);
    expect(body).toContain('and 480 more.');
  });

  it('keeps no backtick of a model or a file name', () => {
    const { body, comments } = write({
      problems: [
        problem({ title: 'a`b', reason: 'c\\`d', places: [{ file: 'e`.ts', startLine: 1 }] }),
      ],
    });
    expect(comments).toEqual([]);
    expect(body.match(/`/g)).toHaveLength(2);
    expect(body).not.toContain('\\');
  });
});
