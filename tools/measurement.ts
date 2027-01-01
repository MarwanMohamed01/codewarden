import { type Finding, type Tool, tools } from '@codewarden/findings';

interface Place {
  file: string;
  startLine: number;
  endLine: number;
}

interface KeyEntry extends Place {
  id: string;
  category: string;
  alsoAt?: Place[];
  commit?: string;
  packageName?: string;
}

export interface AnswerKey {
  commit: string;
  planted: (KeyEntry & { title: string; severity: string; expectedTools: Tool[] })[];
  decoys: KeyEntry[];
}

export interface Judgements {
  /** Which kind of problem a rule is about. A rule that is not here can only be unplanned. */
  rules: Partial<Record<Tool, Record<string, string>>>;
  /** Reports about something that is not in the key, judged by hand. */
  unplanned: {
    tool: Tool;
    ruleId: string;
    file?: string;
    verdict: 'real' | 'false alarm' | 'remark';
    why: string;
  }[];
}

interface ToolScore {
  tool: Tool;
  reports: number;
  real: number;
  falseAlarms: number;
  remarks: number;
  planted: Set<string>;
}

type Spot = Pick<Finding, 'file' | 'startLine' | 'endLine' | 'commit' | 'packageName'>;

function isAt(finding: Spot, place: Place): boolean {
  if (finding.file !== place.file) return false;
  // Without a line, the report is about the whole file.
  if (finding.startLine === undefined) return true;
  const end = finding.endLine ?? finding.startLine;
  return finding.startLine <= place.endLine && end >= place.startLine;
}

/** The same kind of problem in the same place. The place alone is not enough. */
export function matches(finding: Spot, kind: string | undefined, entry: KeyEntry): boolean {
  if (kind !== entry.category) return false;
  if (entry.packageName) return finding.packageName === entry.packageName;
  if (entry.commit && finding.commit !== entry.commit) return false;
  return [entry, ...(entry.alsoAt ?? [])].some((place) => isAt(finding, place));
}

/** Which kind of problem a finding is about, or undefined when its rule is not about a planted kind. */
export function kindOf({ rules }: Judgements, finding: Finding): string | undefined {
  if (finding.packageName) return 'dependency';
  return new Map(Object.entries(rules[finding.tool] ?? {})).get(finding.ruleId);
}

export function measure(key: AnswerKey, judgements: Judgements, findings: Finding[]): ToolScore[] {
  return tools
    .map((tool) => {
      const score: ToolScore = {
        tool,
        reports: 0,
        real: 0,
        falseAlarms: 0,
        remarks: 0,
        planted: new Set(),
      };
      for (const finding of findings.filter((f) => f.tool === tool)) {
        score.reports++;
        const kind = kindOf(judgements, finding);
        const planted = key.planted.filter((entry) => matches(finding, kind, entry));
        if (planted.length > 0) {
          score.real++;
          for (const { id } of planted) score.planted.add(id);
          continue;
        }
        if (key.decoys.some((entry) => matches(finding, kind, entry))) {
          score.falseAlarms++;
          continue;
        }
        const verdict = judgements.unplanned.find(
          (u) =>
            u.tool === tool &&
            u.ruleId === finding.ruleId &&
            (u.file === undefined || u.file === finding.file),
        )?.verdict;
        if (!verdict) {
          const place = `${finding.file}:${String(finding.startLine ?? 0)}`;
          throw new Error(`Not judged yet: ${tool} ${finding.ruleId} at ${place}`);
        }
        if (verdict === 'real') score.real++;
        else if (verdict === 'false alarm') score.falseAlarms++;
        else score.remarks++;
      }
      return score;
    })
    .filter((score) => score.reports > 0);
}

export const percent = (part: number, whole: number) =>
  whole === 0 ? '-' : `${String(Math.round((100 * part) / whole))}%`;

export const table = (header: string[], rows: (string | number)[][]) =>
  [header, header.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

export function toMarkdown(key: AnswerKey, scores: ToolScore[]): string {
  const total = key.planted.length;
  const foundBy = new Map(
    key.planted.map(({ id }) => [id, scores.filter((s) => s.planted.has(id)).map((s) => s.tool)]),
  );
  const toolsFor = (id: string) => foundBy.get(id) ?? [];
  const found = key.planted.filter(({ id }) => toolsFor(id).length > 0);
  const several = found.filter(({ id }) => toolsFor(id).length > 1);
  const sum = (pick: (score: ToolScore) => number) =>
    scores.reduce((result, score) => result + pick(score), 0);

  const measured = new Set(scores.map((s) => s.tool));
  const guesses = key.planted.flatMap(({ id, expectedTools }) =>
    expectedTools.filter((tool) => measured.has(tool)).map((tool) => toolsFor(id).includes(tool)),
  );

  return `# Measurement of the scanners

Made by \`npm run measure\` from \`findings.json\`, \`answer-key.json\` and \`judgements.json\`. Do not edit it
by hand. Sample commit: \`${key.commit.slice(0, 7)}\`.

## Each tool

- **Real:** reports about a real problem, planted or not.
- **Precision:** the share of the reports that are real. Low precision means noise.
- **Recall:** the share of the ${String(total)} planted problems that the tool found.
- **Only this tool:** planted problems that no other tool found.

${table(
  [
    'Tool',
    'Reports',
    'Real',
    'False alarms',
    'Remarks',
    'Precision',
    'Planted found',
    'Recall',
    'Only this tool',
  ],
  [
    ...scores.map((s) => [
      s.tool,
      s.reports,
      s.real,
      s.falseAlarms,
      s.remarks,
      percent(s.real, s.reports),
      s.planted.size,
      percent(s.planted.size, total),
      [...s.planted].filter((id) => toolsFor(id).length === 1).length,
    ]),
    [
      '**All together**',
      sum((s) => s.reports),
      sum((s) => s.real),
      sum((s) => s.falseAlarms),
      sum((s) => s.remarks),
      percent(
        sum((s) => s.real),
        sum((s) => s.reports),
      ),
      found.length,
      percent(found.length, total),
      '',
    ],
  ],
)}

**Overlap:** ${String(several.length)} of the ${String(found.length)} found problems were reported by more than one tool.
**My guesses:** ${String(guesses.filter(Boolean).length)} of ${String(guesses.length)} guesses "this tool finds this problem" were right.

## Each planted problem

${table(
  ['Problem', 'What', 'Severity', 'Found by'],
  key.planted.map(({ id, title, severity }) => [
    id,
    title,
    severity,
    toolsFor(id).join(', ') || '**nobody**',
  ]),
)}
`;
}
