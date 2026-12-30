// Usage: node tools/measure.ts [new findings file from normalize.ts]
import { readFileSync, writeFileSync } from 'node:fs';
import type { Finding } from '@codewarden/findings';
import { format, resolveConfig } from 'prettier';
import { type AnswerKey, type Judgements, measure, toMarkdown } from './measurement.ts';

const folder = new URL('../benchmarks/sample/', import.meta.url);
const read = (file: URL | string): unknown => JSON.parse(readFileSync(file, 'utf8'));

const newFindings = process.argv[2];
if (newFindings) {
  // Without the messages: Semgrep's texts may not be shared, and the measurement does not need them.
  const findings = (read(newFindings) as Finding[]).map((f) => ({ ...f, message: '' }));
  writeFileSync(new URL('findings.json', folder), JSON.stringify(findings, null, 2) + '\n');
}

const key = read(new URL('answer-key.json', folder)) as AnswerKey;
const judgements = read(new URL('judgements.json', folder)) as Judgements;
const findings = read(new URL('findings.json', folder)) as Finding[];
const output = new URL('MEASUREMENT.md', folder);
const options = (await resolveConfig(output)) ?? {};
const markdown = toMarkdown(key, measure(key, judgements, findings));
writeFileSync(output, await format(markdown, { ...options, parser: 'markdown' }));
