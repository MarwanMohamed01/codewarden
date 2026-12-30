import { expect, it } from 'vitest';
import { isFinding } from './check.ts';
import { findingSchema } from './finding.ts';

const finding = {
  tool: 'eslint',
  ruleId: 'x',
  level: 'error',
  message: 'm',
  file: 'src/a.ts',
  startLine: 3,
  endLine: 4,
  commit: 'a'.repeat(40),
  packageName: 'p',
};

const long = [200, 201, 214, 215, 500, 501, 1000, 1001].map((length) => 'x'.repeat(length));
const values = [
  ...long,
  ...[null, true, [], ['eslint'], {}, '', 'x', 'eslint', 'sonar', 'Error', 'note', 'toString'],
  ...[0, -1, 1, 3, 4, 1.5, 1e7, 1e7 + 1, 1e300, '3', '\u{1F600}'.repeat(100)],
  ...['a'.repeat(39), 'A'.repeat(40), `${'a'.repeat(40)}\n`, 'b'.repeat(40)],
];
const keys = [...Object.keys(finding), 'extra', 'constructor', '__proto__'];

/** Every case goes through JSON, exactly like an upload. */
const cases = [
  ...values,
  finding,
  ...keys.map((key) => Object.fromEntries(Object.entries(finding).filter(([k]) => k !== key))),
  ...keys.flatMap((key) =>
    values.map((value) => Object.fromEntries([...Object.entries(finding), [key, value]])),
  ),
  // The two lines depend on each other.
  { ...finding, startLine: undefined },
  { ...finding, endLine: undefined },
  { ...finding, startLine: undefined, endLine: undefined },
].map((value) => JSON.stringify(value));

it('always agrees with the schema', () => {
  const answers = cases.map((json) => isFinding(JSON.parse(json)));
  expect(answers).toEqual(cases.map((json) => findingSchema.safeParse(JSON.parse(json)).success));
  expect(answers).toContain(true);
  expect(answers).toContain(false);
});
