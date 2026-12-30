import { type Finding, tools } from './finding.ts';

type Check = (value: unknown) => boolean;

const text =
  (min: number, max: number): Check =>
  (value) =>
    typeof value === 'string' && value.length >= min && value.length <= max;
const oneOf = (values: readonly unknown[]): Check => {
  const allowed = new Set(values);
  return (value) => allowed.has(value);
};
const line: Check = (value) =>
  Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 1e7;

const checks = {
  tool: oneOf(tools),
  ruleId: text(1, 200),
  level: oneOf(['error', 'warning', 'note']),
  message: text(0, 1000),
  file: text(1, 500),
  startLine: line,
  endLine: line,
  commit: (value) => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value),
  packageName: text(0, 214),
} satisfies Record<keyof Finding, Check>;

const checkOf = new Map<string, Check>(Object.entries(checks));
const required = ['tool', 'ruleId', 'level', 'message', 'file'];

/**
 * The same rules as `findingSchema`, for a value that comes from JSON. Zod is too slow for a free
 * Worker, which has 10 ms of CPU time for each request. A test proves that both always agree.
 */
export function isFinding(value: unknown): value is Finding {
  if (typeof value !== 'object' || value === null) return false;
  if (!required.every((key) => Object.hasOwn(value, key))) return false;
  if (!Object.entries(value).every(([key, field]) => checkOf.get(key)?.(field))) return false;
  const { startLine, endLine } = value as Finding;
  return endLine === undefined || endLine >= (startLine ?? Infinity);
}
