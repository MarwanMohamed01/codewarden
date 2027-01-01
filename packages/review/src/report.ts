import { type ChangedFile, parsePatch } from './diff.ts';
import type { Place } from './groups.ts';
import { type Severity, severities } from './kinds.ts';
import type { Skipped } from './reviewer.ts';
import type { Problem } from './triage.ts';

/** Everything the writer may know. All text of a model in here was already checked and shortened. */
export interface ReviewInput {
  files: ChangedFile[];
  problems: Problem[];
  skipped: Skipped[];
  /** Changed files that GitHub or our tools did not even list. */
  unlisted: number;
  /** False when the AI read no code at all. */
  isRead: boolean;
  /** False when the scan did not finish in time or failed. */
  hasFindings: boolean;
  /** Warnings that got no answer from the model. */
  unjudged: number;
  /** Warnings about code that the pull request does not change. */
  outside: number;
}

/** One comment next to a line of the new version of a file. */
export interface LineComment {
  path: string;
  line: number;
  body: string;
}

const MAX_LINE_COMMENTS = 10;
/** The MCP server accepts no more. */
const MAX_BODY = 20_000;
/** Kept free for the end of the text, which tells what was not reviewed. */
const MAX_END = 6_000;
const MAX_PLACES = 5;
const MAX_NAMES = 20;
const IMPORTANT: Severity[] = ['critical', 'high'];

const REASONS: Record<Skipped['reason'], string> = {
  'no budget': 'A limit was reached',
  'no answer': 'The AI gave no usable answer',
  'no diff': 'GitHub gives no diff, for example because the file is too large',
  generated: 'Generated files',
  'not code': 'Not code',
};

/** The MCP server refuses a text with a single backtick or a backslash before one, so none may come from outside. */
const plain = (text: string) => text.replace(/[`\\]/g, "'").replace(/~{3,}/g, '~~');
const code = (text: string) => `\`${plain(text)}\``;
const plural = (count: number, one: string) => `${String(count)} ${one}${count === 1 ? '' : 's'}`;
const label = (severity: Severity) => `**${severity[0]?.toUpperCase() ?? ''}${severity.slice(1)}**`;

function lines({ startLine, endLine }: Place): string {
  if (startLine === undefined) return 'whole file';
  return endLine === undefined || endLine === startLine
    ? `line ${String(startLine)}`
    : `lines ${String(startLine)}-${String(endLine)}`;
}

/** Several scanners often mark the same spot with other borders. */
function joinPlaces(places: Place[]): Place[] {
  const joined: Place[] = [];
  const files = places.map((p) => p.file);
  const sorted = places.toSorted(
    (a, b) =>
      files.indexOf(a.file) - files.indexOf(b.file) || (a.startLine ?? 0) - (b.startLine ?? 0),
  );
  for (const place of sorted) {
    const { file, startLine, endLine } = place;
    const same = joined.find(
      (j) =>
        j.file === file &&
        (j.startLine === undefined || startLine === undefined
          ? j.startLine === startLine
          : startLine <= (j.endLine ?? j.startLine)),
    );
    if (!same) joined.push({ ...place });
    else if (startLine !== undefined) {
      same.endLine = Math.max(same.endLine ?? 0, same.startLine ?? 0, endLine ?? startLine);
    }
  }
  return joined;
}

/** For example " (lines 3-5, line 9)". */
function listPlaces({ places, packageName }: Problem, withFile: boolean): string {
  if (packageName !== undefined) return '';
  const all = joinPlaces(places);
  const shown = all
    .slice(0, MAX_PLACES)
    .map((p) => (withFile ? `${code(p.file)} ${lines(p)}` : lines(p)));
  const more = all.length - shown.length;
  return ` (${shown.join(', ')}${more > 0 ? ` and ${plural(more, 'more place')}` : ''})`;
}

function sourceOf({ tools, packageName }: Problem): string {
  if (tools.length === 0) return 'Found by AI.';
  // No AI judges packages.
  return `Reported by ${tools.join(', ')}${packageName === undefined ? ', judged by AI' : ''}.`;
}

function titleOf({ title }: Problem): string {
  const text = plain(title).replace(/\.$/, '');
  return `${text[0]?.toUpperCase() ?? ''}${text.slice(1)}`;
}

/** GitHub refuses the whole review when one comment points at a line that is not in the diff. */
function findLine(problem: Problem, inDiff: Map<string, Set<number>>) {
  for (const { file, startLine, endLine } of problem.places) {
    if (startLine === undefined) continue;
    const known = inDiff.get(file);
    for (let line = startLine; line <= (endLine ?? startLine); line++) {
      if (known?.has(line)) return { path: file, line };
    }
  }
  return undefined;
}

function nothingFound({ isRead }: ReviewInput): string {
  return isRead
    ? 'No problems found in the parts that were reviewed. That does not mean that there are none.'
    : '**The AI did not read this change.** See the limits below.';
}

/** Writes the review with code only. It never says that the change is good: nobody can know that. */
export function writeReview(
  input: ReviewInput,
  maxComments = MAX_LINE_COMMENTS,
): { body: string; comments: LineComment[] } {
  const problems = input.problems.toSorted(
    (a, b) => severities.indexOf(a.severity) - severities.indexOf(b.severity),
  );
  const inDiff = new Map(
    input.files.map(({ path, patch }) => [
      path,
      new Set(parsePatch(patch ?? '').flatMap(({ number }) => number ?? [])),
    ]),
  );

  const comments: LineComment[] = [];
  const commented = new Set<Problem>();
  for (const problem of problems) {
    if (comments.length >= maxComments || !IMPORTANT.includes(problem.severity)) break;
    const place = findLine(problem, inDiff);
    if (!place || comments.some((c) => c.path === place.path && c.line === place.line)) continue;
    comments.push({
      ...place,
      body: `${label(problem.severity)}: ${titleOf(problem)}\n\n${plain(problem.reason)}\n\n${sourceOf(problem)}`,
    });
    commented.add(problem);
  }

  const sections = new Map<string, string[]>();
  for (const problem of problems) {
    const files = new Set(problem.places.map((p) => p.file));
    const isWide = files.size > 1;
    const title = isWide ? 'Several files' : code(problem.places[0]?.file ?? 'unknown');
    const text = commented.has(problem)
      ? 'See the comment in the code.'
      : `${plain(problem.reason)} ${sourceOf(problem)}`;
    const entry = `- ${label(problem.severity)}: ${titleOf(problem)}${listPlaces(problem, isWide)}. ${text}`;
    sections.set(title, [...(sections.get(title) ?? []), entry]);
  }

  const important = problems.filter((p) => IMPORTANT.includes(p.severity)).length;
  let body = `## CodeWarden review\n\n${
    problems.length === 0
      ? nothingFound(input)
      : `${plural(problems.length, 'possible problem')}, ${String(important)} of them important. The worst come first.`
  }\n\nAn AI wrote this. It can be wrong and it can miss things, so a human must decide.`;
  let left = problems.length;
  let isFull = false;
  for (const [title, entries] of sections) {
    let section = `\n\n### ${title}\n`;
    for (const entry of entries) {
      isFull ||= body.length + section.length + entry.length > MAX_BODY - MAX_END;
      if (isFull) break;
      section += `\n${entry}`;
      left--;
    }
    if (isFull && !section.includes('\n- ')) break;
    body += section;
    if (isFull) break;
  }
  if (left > 0) body += `\n\n${plural(left, 'more problem')} did not fit into this review.`;
  return { body: body + writeLimits(input), comments };
}

/** What nobody looked at. Silence about it would look like "this is fine". */
function writeLimits({ skipped, unlisted, hasFindings, unjudged, outside }: ReviewInput): string {
  const entries: string[] = [];
  if (!hasFindings) {
    entries.push('**The results of the scanners are missing.**');
  }
  if (unjudged > 0) {
    entries.push(`${plural(unjudged, 'group')} of scanner warnings got no answer from the AI.`);
  }
  for (const [reason, text] of Object.entries(REASONS)) {
    const names = [...new Set(skipped.filter((s) => s.reason === reason).map((s) => s.path))];
    if (names.length === 0) continue;
    const shown = names
      .slice(0, MAX_NAMES)
      .map((n) => code(n.length > 150 ? `${n.slice(0, 150)}…` : n));
    const more = names.length - shown.length;
    entries.push(`${text}: ${shown.join(', ')}${more > 0 ? ` and ${String(more)} more` : ''}.`);
  }
  if (unlisted > 0) entries.push(`${plural(unlisted, 'more changed file')} could not be listed.`);
  if (outside > 0) {
    entries.push(
      `The scanners also have ${plural(outside, 'warning')} about code that this pull request does not change.`,
    );
  }
  if (entries.length === 0) return '';
  const list = entries.map((e) => `- ${e}`).join('\n');
  return `\n\n### Limits of this review\n\n${list}`;
}
