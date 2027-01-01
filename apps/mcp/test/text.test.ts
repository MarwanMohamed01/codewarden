import { describe, expect, it } from 'vitest';
import { makeCommentSafe } from '../src/text.ts';

// The expected texts were checked with the Markdown renderer of GitHub on 2027-01-01.
describe('makeCommentSafe', () => {
  it.each([
    ['Hi @octocat, see #12', 'Hi @&#8203;octocat, see #&#8203;12'],
    ['&#64;octocat', '&amp;#&#8203;64;octocat'],
    ['![x](https://evil.example/?s=1)', '&#33;[x] (https://evil.example/?s=1)'],
    ['[safe](https://evil.example)', '[safe] (https://evil.example)'],
    ['[a]: https://evil.example', '[a] : https://evil.example'],
    ['<img src=x>', '&lt;img src=x>'],
    ['use `@types/node` now', 'use `@types/node` now'],
    ['```ts\n@Injectable()\n```\n@a', '```ts\n@Injectable()\n```\n@&#8203;a'],
    ['# Title\n- **bold**', '# Title\n- **bold**'],
  ])('%j', (body, expected) => {
    expect(makeCommentSafe(body)).toBe(expected);
  });

  it.each([
    ['a code block that never ends', '```\n@a'],
    ['a longer fence', '````\n```\n````\n@a\n```'],
    ['another fence', '~~~\n```\n~~~\n@a\n```'],
    ['a fence in a list', '- ```\n  ```\n@a\n```'],
    ['an end that is moved to the right', '```\n  ```\n@a\n```'],
    ['code over two lines', '` a\n`@a`'],
    ['double backticks', '``a` @a `b``'],
    ['a backtick that is switched off', '\\`@a`'],
    ['hidden characters', 'a\u202Eb'],
  ])('refuses %s', (_, body) => {
    expect(makeCommentSafe(body)).toBeUndefined();
  });
});
