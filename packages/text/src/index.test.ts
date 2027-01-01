import { describe, expect, it } from 'vitest';
import { hasHidden, replaceHidden } from './index.ts';

const hidden = [
  ['a control character', '\u0000'],
  ['a carriage return', '\r'],
  ['a zero-width space', '\u200B'],
  ['a change of direction', '\u202E'],
  ['a line separator', '\u2028'],
  ['half of a character', '\uD800'],
  ['a tag letter', '\u{E0041}'],
  ['a variation selector', '\uFE0F'],
  ['a rare variation selector', '\u{E0100}'],
  ['a Mongolian variation selector', '\u180B'],
  ['a blank Korean letter', '\u3164'],
  ['a blank half-width letter', '\uFFA0'],
  ['a grapheme joiner', '\u034F'],
  ['an invisible Khmer vowel', '\u17B4'],
  ['an empty Braille letter', '\u2800'],
] as const;

describe('hidden characters', () => {
  it.each(hidden)('finds and replaces %s', (_, character) => {
    expect(hasHidden(`a${character}b`)).toBe(true);
    expect(replaceHidden(`a${character}b${character}`, () => '?')).toBe('a?b?');
  });

  it.each(['', 'plain text', 'a\n\tb', 'Grüße, مرحبا, 你好, 한글', 'done 🎉'])(
    'leaves %j alone',
    (text) => {
      expect(hasHidden(text)).toBe(false);
      expect(replaceHidden(text, () => '?')).toBe(text);
    },
  );
});
