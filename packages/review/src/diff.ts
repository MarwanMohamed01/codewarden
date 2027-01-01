/** One file of a pull request, as `get_diff` returns it. Without a patch, nobody has read its changes. */
export interface ChangedFile {
  path: string;
  status: string;
  patch?: string | undefined;
}

/** Nobody writes longer lines by hand, and one such line could push all other code out of a question. */
const MAX_LINE = 300;

interface Line {
  /** The number in the new version of the file. A deleted line has none. */
  number: number | undefined;
  kind: '+' | '-' | ' ';
  text: string;
}

export function parsePatch(patch: string): Line[] {
  const lines: Line[] = [];
  let next = 0;
  for (const raw of patch.split('\n')) {
    const start = /^@@ -[\d,]+ \+(\d+)[\d,]* @@/.exec(raw)?.[1];
    const kind = raw[0];
    const text = raw.slice(1);
    if (start !== undefined) next = Number(start);
    else if (kind === '+' || kind === ' ') lines.push({ number: next++, kind, text });
    else if (kind === '-') lines.push({ number: undefined, kind, text });
  }
  return lines;
}

/** Code as the model sees it: "12+ text" is a new line, "12  text" an old one, "-  text" a deleted one. */
export function showLines(lines: Line[]): string {
  return lines
    .map((l) => `${String(l.number ?? '')}${l.kind} ${l.text.slice(0, MAX_LINE)}`)
    .join('\n');
}
