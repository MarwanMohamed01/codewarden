import { isRecord } from './json.ts';

interface TextRule {
  type: 'string';
  description: string;
  minLength?: number;
  maxLength?: number;
  enum?: string[];
}

interface NumberRule {
  type: 'integer';
  description: string;
  minimum: number;
  maximum: number;
}

/** The small part of JSON Schema that our tools use. */
export interface Schema {
  type: 'object';
  properties: Record<string, TextRule | NumberRule>;
  required: string[];
  additionalProperties: false;
}

/** Says what is wrong with the arguments of a tool, or returns undefined when they are fine. */
export function findProblem(schema: Schema, args: unknown): string | undefined {
  if (!isRecord(args)) return 'The arguments must be an object';
  const rules = new Map(Object.entries(schema.properties));
  const values = new Map(Object.entries(args));
  // The name of an unknown argument is not repeated: it could be hostile text.
  if ([...values.keys()].some((name) => !rules.has(name))) return 'Unknown argument';
  for (const [name, rule] of rules) {
    const value = values.get(name);
    if (value === undefined) {
      if (schema.required.includes(name)) return `"${name}" is missing`;
    } else if (!(rule.type === 'string' ? fitsText(rule, value) : fitsNumber(rule, value))) {
      return `"${name}" is not valid`;
    }
  }
  return undefined;
}

function fitsText(rule: TextRule, value: unknown): boolean {
  return (
    typeof value === 'string' &&
    value.length >= (rule.minLength ?? 0) &&
    value.length <= (rule.maxLength ?? Infinity) &&
    (rule.enum?.includes(value) ?? true)
  );
}

function fitsNumber(rule: NumberRule, value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= rule.minimum &&
    value <= rule.maximum
  );
}
