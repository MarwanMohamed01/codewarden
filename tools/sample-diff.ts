// Usage: npm run sample-diff
// Downloads the public sample repo and writes benchmarks/sample/diff.json: the sample as one pull request that adds every file, with the secrets
// hidden. So the agents can be measured without the sample repo, also in CI.
import { readFileSync, writeFileSync } from 'node:fs';
import { type ChangedFile, hideSecretsInPatch } from '@codewarden/review';

/** These say that there are planted bugs, which would be a hint. */
const HINTS = new Set(['README.md']);
const HINT_LINE = /^( *"description": ")Deliberately unsafe[^"]*/gm;
/** The MCP server gives no diff above this size either. */
const MAX_LENGTH = 64 * 1024;

const folder = new URL('../benchmarks/sample/', import.meta.url);
const { commit } = JSON.parse(readFileSync(new URL('answer-key.json', folder), 'utf8')) as {
  commit: string;
};
const REPO = 'MarwanMohamed01/codewarden-sample';

async function load(url: string): Promise<Response> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${url}: ${String(response.status)}`);
  return response;
}

const { tree } = (await (
  await load(`https://api.github.com/repos/${REPO}/git/trees/${commit}?recursive=1`)
).json()) as { tree: { path: string; type: string }[] };
const files: ChangedFile[] = await Promise.all(
  tree
    .filter(({ path, type }) => type === 'blob' && !HINTS.has(path))
    .map(async ({ path }) => {
      const text = await (
        await load(`https://raw.githubusercontent.com/${REPO}/${commit}/${path}`)
      ).text();
      const lines = text
        .replace(/\n$/, '')
        .replace(HINT_LINE, '$1A small invoices API.')
        .split('\n');
      const patch = `@@ -0,0 +1,${String(lines.length)} @@\n${lines.map((l) => `+${l}`).join('\n')}`;
      return {
        path,
        status: 'added',
        ...(patch.length > MAX_LENGTH ? {} : { patch: hideSecretsInPatch(patch) }),
      };
    }),
);
writeFileSync(new URL('diff.json', folder), JSON.stringify({ commit, files }, null, 2) + '\n');
console.log(
  `${String(files.length)} files, ${String(files.filter((f) => !f.patch).length)} without a diff`,
);
