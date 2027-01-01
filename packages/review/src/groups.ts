import type { Finding } from '@codewarden/findings';
import { type ChangedFile, parsePatch } from './diff.ts';

export interface Place {
  file: string;
  /** Missing when the whole file is meant. */
  startLine?: number | undefined;
  endLine?: number | undefined;
}

/** Warnings that are judged together, because they are about the same spot, package or rule. */
export interface Group {
  id: number;
  places: Place[];
  findings: Finding[];
  packageName?: string | undefined;
}

/** From this number on, one rule in one file is one group, and not one for each line. */
const MANY = 3;

const placeOf = ({ file, startLine, endLine }: Finding): Place => ({ file, startLine, endLine });
const ruleOf = ({ file, tool, ruleId }: Finding) => JSON.stringify([file, tool, ruleId]);

function collect<T>(items: T[], keyOf: (item: T) => string): T[][] {
  const lists = new Map<string, T[]>();
  for (const item of items) {
    const list = lists.get(keyOf(item));
    if (list) list.push(item);
    else lists.set(keyOf(item), [item]);
  }
  return [...lists.values()];
}

/** Puts findings with common lines together. The list must be from one file. */
function bySpot(findings: Finding[]): Finding[][] {
  const groups: Finding[][] = [];
  let end = 0;
  for (const f of findings.toSorted((a, b) => (a.startLine ?? 0) - (b.startLine ?? 0))) {
    const last = groups.at(-1);
    if (last && f.startLine !== undefined && f.startLine <= end) last.push(f);
    else groups.push([f]);
    end = Math.max(end, f.endLine ?? f.startLine ?? 0);
  }
  return groups;
}

/** The scan reads the whole repo, but a review is only about what the pull request changes. */
function isInChange(finding: Finding, file: ChangedFile | undefined, added: Set<number>): boolean {
  if (!file) return false;
  if (finding.packageName !== undefined || file.status === 'added') return true;
  if (finding.startLine === undefined) return false;
  const end = finding.endLine ?? finding.startLine;
  return [...added].some((line) => line >= (finding.startLine ?? 0) && line <= end);
}

/** Sorts and joins the findings with code only, before a model sees them. */
export function groupFindings(
  files: ChangedFile[],
  findings: Finding[],
): { groups: Group[]; outside: Finding[] } {
  const known = new Map(files.map((file) => [file.path, file]));
  const added = new Map(
    files.map(({ path, patch }) => [
      path,
      new Set(
        parsePatch(patch ?? '').flatMap((l) =>
          l.kind === '+' && l.number !== undefined ? [l.number] : [],
        ),
      ),
    ]),
  );
  const isInside = (f: Finding) => isInChange(f, known.get(f.file), added.get(f.file) ?? new Set());
  const inside = findings.filter(isInside);

  const packages = inside.filter((f) => f.packageName !== undefined);
  const byRule = collect(
    inside.filter((f) => f.packageName === undefined),
    ruleOf,
  );
  const many = byRule.filter((list) => list.length >= MANY);
  const rest = byRule.filter((list) => list.length < MANY).flat();
  const lists = [
    ...collect(packages, (f) => JSON.stringify([f.file, f.packageName])),
    ...many,
    ...collect(
      rest.filter((f) => f.startLine === undefined),
      (f) => f.file,
    ),
    ...collect(
      rest.filter((f) => f.startLine !== undefined),
      (f) => f.file,
    ).flatMap(bySpot),
  ];
  return {
    groups: lists.map((list, i) => ({
      id: i + 1,
      places: uniquePlaces(list.map(placeOf)),
      findings: list,
      packageName: list[0]?.packageName,
    })),
    outside: findings.filter((f) => !isInside(f)),
  };
}

export function uniquePlaces(places: Place[]): Place[] {
  return [
    ...new Map(places.map((p) => [JSON.stringify([p.file, p.startLine, p.endLine]), p])).values(),
  ];
}
