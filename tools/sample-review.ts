import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Finding } from '@codewarden/findings';
import {
  type ChangedFile,
  groupFindings,
  judgePackage,
  mergeJudgements,
  type Judgement,
  type Model,
  modelNames,
  planTriage,
  readTriage,
} from '@codewarden/review';
import type { AnswerKey, Judgements } from './measurement.ts';
import { ModelStore } from './model-store.ts';
import { type Opinions, scoreAgents, scoreScanners } from './review-measurement.ts';

export const sample = new URL('../benchmarks/sample/', import.meta.url);
export const answersFolder = fileURLToPath(new URL('answers/', sample));
const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, sample), 'utf8'));

/**
 * What the agents get to see of the sample. Nothing else may be given to them: the answer key and the
 * judgements are only for the scoring.
 */
function readInput(): { files: ChangedFile[]; findings: Finding[] } {
  const { files } = read('diff.json') as { files: ChangedFile[] };
  const findings = (read('findings.json') as Finding[]).filter(({ tool }) => tool !== 'sonar');
  return { files, findings };
}

export async function triageSample(store: ModelStore, model: Model) {
  const { files, findings } = readInput();
  const { groups, outside } = groupFindings(files, findings);
  const judgements: Judgement[] = groups.flatMap((g) => judgePackage(g) ?? []);
  const batches = planTriage(
    files,
    groups.filter((g) => g.packageName === undefined),
  );
  const answers = await Promise.all(
    batches.map(async (b) => readTriage(b, await store.answer(model, b.question))),
  );
  judgements.push(...answers.flatMap((a) => a.judgements));
  return {
    groups,
    outside,
    problems: mergeJudgements(judgements),
    missing: answers.flatMap((a) => a.missing),
  };
}

/** All systems of REVIEW_MEASUREMENT.md, from saved answers only. */
export async function scoreSystems() {
  const key = read('answer-key.json') as AnswerKey;
  const opinions = read('review-judgements.json') as Opinions;
  const scanners = scoreScanners(
    key,
    read('judgements.json') as Judgements,
    read('findings.json') as Finding[],
  );
  const triaged = await Promise.all(
    modelNames.map(async (model) => {
      const { problems } = await triageSample(new ModelStore(answersFolder), model);
      return {
        name: `triager, ${model.split('/').at(-1) ?? model}`,
        score: scoreAgents(key, opinions, problems),
      };
    }),
  );
  return [{ name: 'scanners alone', score: scanners }, ...triaged];
}
