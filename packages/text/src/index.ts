/**
 * Characters that a human cannot see but an AI model reads: control, direction and zero-width characters,
 * "variation selectors", blank letters, and everything else that Unicode says is normally not shown (DI).
 * Tab and line break are normal in code, so they do not count. This is the only list: the scan, the public
 * Worker and the MCP server all use it.
 */
const hidden =
  // eslint-disable-next-line security/detect-unsafe-regex -- it looks at one character at a time
  /(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{DI}\u2800]/gu;

/** Most text has only ordinary characters. This quick look saves CPU time. */
const isPlain = (text: string) => !/[^\t\n -~]/.test(text);

export function hasHidden(text: string): boolean {
  return !isPlain(text) && text.search(hidden) !== -1;
}

export function replaceHidden(text: string, replacement: (character: string) => string): string {
  return isPlain(text) ? text : text.replace(hidden, replacement);
}
