/**
 * Characters that a human cannot see but an AI model reads: control, direction and zero-width characters,
 * "variation selectors" and blank letters. Tab and line break are normal in code.
 */
const hidden =
  // eslint-disable-next-line security/detect-unsafe-regex -- it looks at one character at a time
  /(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\u115F\u1160\u3164\uFFA0\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]/gu;

/** Makes hidden characters visible, for example as "[U+200B]". Line numbers stay the same. */
export function showHidden(text: string): string {
  // Most code has only ordinary characters. This quick look saves CPU time.
  if (!/[^\t\n -~]/.test(text)) return text;
  return text.replace(
    hidden,
    (c) => `[U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}]`,
  );
}

function hasHidden(text: string): boolean {
  return text.search(hidden) !== -1;
}

/** A normal path inside the repo, such as "src/app.ts". */
export function isSafePath(path: string): boolean {
  return (
    !hasHidden(path) &&
    !/[\t\n\\]/.test(path) &&
    path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

/**
 * Makes the text of a comment harmless. An AI model writes it after reading hostile text, so outside of
 * code it must not notify people (@name), load pictures (which can carry data out), use HTML, hide the
 * address of a link or leave a trace in other issues (#1).
 *
 * Code stays as it is. Returns undefined when GitHub could see other borders of the code than we do.
 */
export function makeCommentSafe(body: string): string | undefined {
  if (hasHidden(body) || body.includes('````')) return undefined;
  const lines: string[] = [];
  let inBlock = false;
  for (const line of body.split('\n')) {
    const fence = line.startsWith('```');
    if (inBlock) {
      // GitHub also accepts an end that is moved to the right.
      if (/^ +```[ \t]*$/.test(line)) return undefined;
      if (fence && line.slice(3).trim() === '') inBlock = false;
      lines.push(line);
    } else if (fence && !line.slice(3).includes('`')) {
      inBlock = true;
      lines.push(line);
    } else {
      const parts = line.split('`');
      // Every line must have complete pairs of single backticks, and no other kind of code.
      if (parts.length % 2 === 0 || /``|\\`|~~~/.test(line)) return undefined;
      lines.push(parts.map((part, i) => (i % 2 === 0 ? escapeProse(part) : part)).join('`'));
    }
  }
  return inBlock ? undefined : lines.join('\n');
}

/** "&#8203;" is an invisible space. It breaks a name or number apart without changing how it looks. */
function escapeProse(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replace(/#(?=\d)/g, '#&#8203;')
    .replaceAll('<', '&lt;')
    .replaceAll('![', '&#33;[')
    .replaceAll('](', '] (')
    .replaceAll(']:', '] :')
    .replaceAll('@', '@&#8203;');
}
