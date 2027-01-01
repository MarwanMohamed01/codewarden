import { replaceHidden } from '@codewarden/text';

const hide = (secret: string) => `[secret, ${String(secret.length)} characters]`;

/** Forms that are always a key or a token, whatever comes before them. */
const KNOWN =
  /(?<![A-Za-z0-9])(?:(?:AKIA|ASIA)[A-Z0-9]{12,}|(?:gh[a-z]_|github_pat_|sk[-_]|xox[a-z]-|AIza)[\w-]{12,}|eyJ[\w.-]{16,})/g;
/** The password in an address such as postgres://name:password@host. */
const IN_ADDRESS = /(:\/\/[^\s:/@]{0,100}:)([^\s/@]{1,200})(?=@)/g;
const LONG_WORD = /(?<![\w+/-])[\w+/-]{20,}/g;
/** What stands before the commit number of a GitHub Action. That number is public. */
const BEFORE_COMMIT = /uses: [\w./-]{1,100}@$/;

/**
 * Hides secrets before a model sees the code. The number of lines stays the same. It knows the common forms
 * and every long random-looking word, so it also hides some harmless ones, such as checksums. It cannot know
 * a short password or one made of normal words.
 */
export function hideSecrets(code: string): string {
  return code
    .replace(
      /(-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----)([\s\S]*?)(-----END|$)/g,
      (_, begin: string, body: string, end: string) =>
        begin + body.replace(/[A-Za-z0-9+/=]{4,}/g, '[secret]') + end,
    )
    .replace(KNOWN, hide)
    .replace(IN_ADDRESS, (_, before: string, password: string) => before + hide(password))
    .replace(LONG_WORD, (word, at: number, all: string) =>
      looksRandom(word) && !BEFORE_COMMIT.test(all.slice(Math.max(0, at - 107), at))
        ? hide(word)
        : word,
    );
}

/** The same for a diff. The first character of each line (+, - or space) is not part of the code. */
export function hideSecretsInPatch(patch: string): string {
  const lines = patch.split('\n');
  const hidden = hideSecrets(lines.map((l) => l.slice(1)).join('\n')).split('\n');
  return lines.map((l, i) => l.slice(0, 1) + (hidden.at(i) ?? '')).join('\n');
}

function looksRandom(word: string): boolean {
  const digits = (word.match(/\d/g) ?? []).length;
  // A path has slashes too, but is rarely this long with small letters, capitals and digits together.
  if (word.includes('/')) {
    return word.length >= 32 && digits >= 2 && /[a-z]/.test(word) && /[A-Z]/.test(word);
  }
  // Names such as "create-session-token-2" have few digits.
  return digits >= 4 && /[A-Za-z]/.test(word);
}

/**
 * Text that a model wrote after reading hostile code. It may repeat that code, so it becomes one short line
 * without hidden characters and without addresses. The MCP server cleans it once more before posting.
 */
export function cleanModelText(text: string, maxLength: number): string {
  const line = replaceHidden(text.slice(0, maxLength * 4), () => ' ')
    .replace(/\b[a-z][a-z0-9+.-]{1,20}:\/\/\S+/gi, '[link]')
    .replace(/\bwww\.\S+/gi, '[link]')
    .replace(/\s+/g, ' ')
    .trim();
  return line.length <= maxLength ? line : `${line.slice(0, maxLength - 1).toWellFormed()}…`;
}
