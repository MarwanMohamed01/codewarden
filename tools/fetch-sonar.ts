// Usage: node tools/fetch-sonar.ts <project key> <output file>
// Reads the open issues, hotspots and duplicated code of a public SonarQube Cloud project. It needs no token.
import { writeFileSync } from 'node:fs';
import { z } from 'zod';

const PAGE_SIZE = 500;
/** Sonar never gives more than this, and does not say how many are missing. */
const MAX_ITEMS = 10_000;

const [project, output] = process.argv.slice(2);
if (!project || !output) throw new Error('Usage: fetch-sonar.ts <project key> <output file>');

async function get(path: string, params: Record<string, string>): Promise<unknown> {
  const url = new URL(path, 'https://sonarcloud.io/api/');
  url.search = new URLSearchParams(params).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Sonar answered ${String(response.status)} for ${path}`);
  return response.json();
}

async function getAll(path: string, field: string, params: Record<string, string>) {
  const pageSchema = z.object({ paging: z.object({ total: z.number() }) });
  const listSchema = z.record(z.string(), z.unknown());
  const items: unknown[] = [];
  for (let page = 1; page * PAGE_SIZE <= MAX_ITEMS; page++) {
    const answer = await get(path, { ...params, ps: String(PAGE_SIZE), p: String(page) });
    const { paging } = pageSchema.parse(answer);
    if (paging.total >= MAX_ITEMS) break;
    items.push(
      ...z.array(z.unknown()).parse(new Map(Object.entries(listSchema.parse(answer))).get(field)),
    );
    if (items.length >= paging.total) return items;
  }
  throw new Error(`Could not read all ${field}`);
}

// A project that was never analysed also has zero issues, so check that an analysis exists.
const analyses = z
  .object({ analyses: z.array(z.object({ date: z.string(), revision: z.string().optional() })) })
  .parse(await get('project_analyses/search', { project, ps: '1' }));
const latest = analyses.analyses[0];
if (!latest) throw new Error('This project has no analysis yet');

const issues = await getAll('issues/search', 'issues', {
  componentKeys: project,
  resolved: 'false',
});
const hotspots = await getAll('hotspots/search', 'hotspots', {
  projectKey: project,
  status: 'TO_REVIEW',
});

// Copied code is not an issue in Sonar, so it needs its own requests.
const fileSchema = z.object({
  key: z.string(),
  measures: z.array(z.object({ value: z.string().optional() })),
});
const files = z.array(fileSchema).parse(
  await getAll('measures/component_tree', 'components', {
    component: project,
    metricKeys: 'duplicated_lines',
    qualifiers: 'FIL',
  }),
);
const duplicationSchema = z.object({
  duplications: z.array(
    z.object({
      blocks: z.array(z.object({ from: z.number(), size: z.number(), _ref: z.string() })).min(2),
    }),
  ),
  files: z.record(z.string(), z.object({ key: z.string() })),
});
// Every group of equal blocks counts once, at its last block. Each file of a group lists the group, so
// the map removes repeats.
const duplications = new Map<string, { component: string; startLine: number; endLine: number }>();
for (const file of files) {
  if (!file.measures.some(({ value }) => Number(value) > 0)) continue;
  const answer = duplicationSchema.parse(await get('duplications/show', { key: file.key }));
  const keys = new Map(Object.entries(answer.files));
  for (const { blocks } of answer.duplications) {
    const places = blocks
      .map(({ from, size, _ref }) => ({
        component: keys.get(_ref)?.key ?? file.key,
        startLine: from,
        endLine: from + size - 1,
      }))
      .sort((a, b) => a.component.localeCompare(b.component) || a.startLine - b.startLine);
    const last = places.at(-1);
    if (last) duplications.set(JSON.stringify(places), last);
  }
}

const report = { issues, hotspots, duplications: [...duplications.values()] };
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(`Analysis of ${latest.date}, commit ${latest.revision ?? 'unknown'}`);
console.log(
  `${String(issues.length)} issues, ${String(hotspots.length)} hotspots, ${String(duplications.size)} duplications`,
);
