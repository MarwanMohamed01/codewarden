// Usage: node tools/review-sample.ts [--live] [name of a model]
// Lets the agents review the sample and prints what they say. Without --live it uses only saved answers.
import { fileURLToPath } from 'node:url';
import { type Model, modelNames, type Problem } from '@codewarden/review';
import { getPlatformProxy } from 'wrangler';
import { type Ask, ModelStore } from './model-store.ts';
import { answersFolder, reviewSample, triageSample } from './sample-review.ts';

/** For each model in one run of this command, so a mistake cannot use up the free 10,000 Neurons of the day. */
const MAX_NEURONS = 2_500;

const args = process.argv.slice(2);
const isLive = args.includes('--live');
const chosen = modelNames.filter((name) =>
  args.some((a) => !a.startsWith('--') && name.includes(a)),
);

const proxy = isLive
  ? await getPlatformProxy<{ AI: { run: Ask } }>({
      configPath: fileURLToPath(new URL('live/wrangler.jsonc', import.meta.url)),
      persist: false,
    })
  : undefined;
const live = proxy && {
  ask: (model: Model, request: object) => proxy.env.AI.run(model, request),
  maxNeurons: MAX_NEURONS,
};
try {
  const reports = await Promise.all(
    (chosen.length > 0 ? chosen : modelNames).map(async (model) => {
      const store = new ModelStore(answersFolder, live);
      const { problems, missing } = await triageSample(store, model);
      const review = await reviewSample(store, model);
      const show = (list: Problem[]) =>
        list
          .map(
            ({ kind, severity, places, title }) =>
              `${severity.padEnd(8)} ${kind.padEnd(18)} ${title} | ${places.map((p) => `${p.file}:${String(p.startLine ?? '-')}`).join(' ')}`,
          )
          .join('\n');
      return `
${model}: ${String(store.calls)} calls, ${store.neurons.toFixed(0)} Neurons
Triager, ${String(missing.length)} groups without an answer
${show(problems)}
Reviewer, ${String(review.failed)} parts without an answer
${show(review.problems)}
Not reviewed: ${review.skipped.map(({ path, reason }) => `${path} (${reason})`).join(', ')}`;
    }),
  );
  console.log(reports.join('\n'));
} finally {
  await proxy?.dispose();
}
