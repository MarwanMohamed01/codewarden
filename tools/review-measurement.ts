import type { Finding } from '@codewarden/findings';
import type { Problem } from '@codewarden/review';
import { type AnswerKey, type Judgements, kindOf, matches, percent, table } from './measurement.ts';

/** One thing that the author of a pull request has to read: a raw warning, or a comment of the agents. */
export interface Comment {
  kind: string | undefined;
  /** A comment of the agents can name more than one place. */
  places: Pick<Finding, 'file' | 'startLine' | 'endLine' | 'commit' | 'packageName'>[];
}

/** What a comment that is not in the answer key is about, judged by hand. */
export interface Opinion {
  verdict: 'real' | 'false alarm' | 'remark';
  /** Comments with the same topic say the same thing. */
  topic: string;
}

interface ReviewScore {
  comments: number;
  real: number;
  falseAlarms: number;
  remarks: number;
  /** Real comments about something that an earlier comment already said. */
  repeats: number;
  planted: Set<string>;
}

/** Scores everything that one system says about the sample. Stops when a comment has no judgement yet. */
export function scoreReview<T extends Comment>(
  key: AnswerKey,
  comments: T[],
  judge: (comment: T) => Opinion | undefined,
): ReviewScore {
  const score: ReviewScore = {
    comments: comments.length,
    real: 0,
    falseAlarms: 0,
    remarks: 0,
    repeats: 0,
    planted: new Set(),
  };
  const topics = new Set<string>();
  const unjudged: string[] = [];
  for (const comment of comments) {
    const isAbout = (entry: AnswerKey['planted'][number] | AnswerKey['decoys'][number]) =>
      comment.places.some((place) => matches(place, comment.kind, entry));
    const planted = key.planted.filter(isAbout);
    const isDecoy = key.decoys.some(isAbout);
    const opinion = planted.length > 0 || isDecoy ? undefined : judge(comment);
    for (const { id } of planted) score.planted.add(id);
    if (isDecoy) {
      // Also when it names a real place next to the safe one: the author would change correct code.
      score.falseAlarms++;
    } else if (planted.length > 0 || opinion?.verdict === 'real') {
      const about = opinion ? [opinion.topic] : planted.map(({ id }) => id);
      score.real++;
      if (about.every((topic) => topics.has(topic))) score.repeats++;
      for (const topic of about) topics.add(topic);
    } else if (opinion?.verdict === 'false alarm') {
      score.falseAlarms++;
    } else if (opinion) {
      score.remarks++;
    } else {
      unjudged.push(
        `${comment.kind ?? 'unknown kind'} at ${comment.places.map((p) => `${p.file}:${String(p.startLine ?? 0)}`).join(' ')}`,
      );
    }
  }
  if (unjudged.length > 0) throw new Error(`Not judged yet: ${unjudged.join(', ')}`);
  return score;
}

/** The score to beat: every warning that the scan uploads is one comment. Sonar is not part of the scan. */
export function scoreScanners(
  key: AnswerKey,
  judgements: Judgements,
  findings: Finding[],
): ReviewScore {
  const comments = findings
    .filter(({ tool }) => tool !== 'sonar')
    .map((finding) => ({ finding, places: [finding], kind: kindOf(judgements, finding) }));
  return scoreReview(key, comments, ({ finding: { tool, ruleId, file } }) => {
    const found = judgements.unplanned.find(
      (u) => u.tool === tool && u.ruleId === ruleId && (u.file ?? file) === file,
    );
    return found && { verdict: found.verdict, topic: `${tool} ${ruleId}` };
  });
}

/** Judgements by hand of what the agents say about things that are not in the answer key. */
export type Opinions = (Opinion & {
  kind: string;
  file?: string;
  startLine?: number;
  why: string;
})[];

export function scoreAgents(key: AnswerKey, opinions: Opinions, problems: Problem[]): ReviewScore {
  const comments = problems.map(({ kind, places, packageName }) => ({
    kind,
    places: places.map((place) => ({ ...place, packageName })),
  }));
  return scoreReview(key, comments, ({ kind, places }) =>
    opinions.find(
      (o) =>
        o.kind === kind &&
        places.every(
          (p) => p.file === (o.file ?? p.file) && p.startLine === (o.startLine ?? p.startLine),
        ),
    ),
  );
}

export function toReviewMarkdown(
  key: AnswerKey,
  systems: { name: string; score: ReviewScore }[],
): string {
  const total = key.planted.length;
  return `# Measurement of the reviews

Made by \`npm run measure\`. Do not edit it by hand. Sample commit: \`${key.commit.slice(0, 7)}\`.

- **Comments:** everything the author of a pull request has to read.
- **Real:** comments about a real problem, planted or not. **Repeats** are the real ones that only say again what
  an earlier comment said.
- **Precision:** the share of the comments that are real. **Recall:** the share of the ${String(total)} planted problems found.

${table(
  [
    'System',
    'Comments',
    'Real',
    'Repeats',
    'False alarms',
    'Remarks',
    'Precision',
    'Planted found',
    'Recall',
  ],
  systems.map(({ name, score: s }) => [
    name,
    s.comments,
    s.real,
    s.repeats,
    s.falseAlarms,
    s.remarks,
    percent(s.real, s.comments),
    s.planted.size,
    percent(s.planted.size, total),
  ]),
)}

${systems
  .map(({ name, score }) => {
    const missed = key.planted.filter(({ id }) => !score.planted.has(id)).map(({ id }) => id);
    return `**Missed by ${name}:** ${missed.join(', ') || 'nothing'}`;
  })
  .join('\n\n')}
`;
}
