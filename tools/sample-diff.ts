// Usage: npm run sample-diff <folder of the sample repo>
// Writes benchmarks/sample/diff.json: the sample as one pull request that adds every file, with the secrets
// hidden. So the agents can be measured without the sample repo, also in CI.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { type ChangedFile, hideSecretsInPatch } from '@codewarden/review';

/** These say that there are planted bugs, which would be a hint. */
const HINTS = new Set(['README.md']);
const HINT_LINE = /^( *"description": ")Deliberately unsafe[^"]*/gm;
/** The MCP server gives no diff above this size either. */
const MAX_LENGTH = 64 * 1024;

const repo = process.argv[2];
if (!repo) throw new Error('Usage: sample-diff.ts <folder of the sample repo>');
const folder = new URL('../benchmarks/sample/', import.meta.url);
const { commit } = JSON.parse(readFileSync(new URL('answer-key.json', folder), 'utf8')) as {
  commit: string;
};
const git = (...args: string[]) =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 2 ** 26 });

const files: ChangedFile[] = git('ls-tree', '-r', '--name-only', commit)
  .split('\n')
  .filter((path) => path !== '' && !HINTS.has(path))
  .map((path) => {
    const lines = git('show', `${commit}:${path}`)
      .replace(/\n$/, '')
      .replace(HINT_LINE, '$1A small invoices API.')
      .split('\n');
    const patch = `@@ -0,0 +1,${String(lines.length)} @@\n${lines.map((l) => `+${l}`).join('\n')}`;
    return {
      path,
      status: 'added',
      ...(patch.length > MAX_LENGTH ? {} : { patch: hideSecretsInPatch(patch) }),
    };
  });
writeFileSync(new URL('diff.json', folder), JSON.stringify({ commit, files }, null, 2) + '\n');
console.log(
  `${String(files.length)} files, ${String(files.filter((f) => !f.patch).length)} without a diff`,
);
