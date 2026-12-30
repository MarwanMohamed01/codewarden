import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// WORKFLOWS lets the same test check another repo, such as the sample.
const folder = process.env.WORKFLOWS ?? '.github/workflows';
const files = readdirSync(folder).filter((name) => /\.ya?ml$/.test(name));

it('there are workflows to check', () => {
  expect(files.length).toBeGreaterThan(0);
});

describe.each(files)('%s', (name) => {
  const lines = readFileSync(join(folder, name), 'utf8')
    .split(/\r?\n/)
    .filter((line) => !/^\s*#/.test(line));
  const text = lines.join('\n');

  it('never runs with extra rights for code from a fork', () => {
    expect(text).not.toMatch(/pull_request_target|workflow_run/);
  });

  it('may only read the code, except the job "upload"', () => {
    expect(text).toMatch(/^permissions:\n {2}contents: read\n(?! )/m);
    const jobs = text.slice(text.search(/^jobs:$/m)).split(/\n(?= {2}[\w-]+:)/);
    for (const job of jobs.filter((j) => /permissions["']?\s*:/.test(j))) {
      expect(job).toMatch(/^ {2}upload:\n/);
      // Exactly one right: asking GitHub for a token that says which run this is.
      expect(job.match(/permissions/g)).toHaveLength(1);
      expect(job).toMatch(/^ {4}permissions:\n {6}id-token: write\n {4}\w/m);
      // Whoever runs code in this job can use the token, so no code of the repo and no packages.
      expect(job).not.toMatch(/actions\/checkout|\b(?:npm|npx|node|pip|python3?|bash|sh)\b/);
      expect(
        job.match(/uses: .*/g)?.every((use) => use.includes('actions/download-artifact@')),
      ).toBe(true);
    }
    expect(text.slice(0, text.search(/^jobs:$/m)).match(/permissions/g)).toHaveLength(1);
  });

  it('uses no secrets', () => {
    expect(text).not.toMatch(/\$\{\{[^}]*\bsecrets\b|secrets: inherit/);
  });

  it('pins every action to a full commit SHA', () => {
    const used = lines.filter((line) => /\buses:/.test(line));
    expect(used.length).toBeGreaterThan(0);
    for (const line of used) expect(line).toMatch(/uses: [\w./-]+@[0-9a-f]{40} # v\d/);
  });

  it('does not leave the token on disk after checkout', () => {
    const checkouts = text.match(/uses: actions\/checkout@/g)?.length;
    expect(text.match(/persist-credentials: false/g)?.length).toBe(checkouts);
  });

  it('puts no GitHub values into commands, where a title or branch name could become code', () => {
    // The only allowed place for ${{ }} is outside "run".
    let runIndent = -1;
    for (const line of lines) {
      const indent = line.search(/\S/);
      if (indent === -1) continue;
      if (runIndent >= 0 && indent <= runIndent) runIndent = -1;
      const start = /^(\s*(?:- )?)run:/.exec(line);
      if (start?.[1] !== undefined) runIndent = start[1].length;
      if (runIndent >= 0) expect(line).not.toContain('${{');
    }
  });

  it('installs packages without running their scripts', () => {
    for (const line of lines.filter((l) => l.includes('npm ci'))) {
      expect(line).toContain('--ignore-scripts');
    }
  });

  it('turns GitHub commands off before a tool prints file names', () => {
    for (const step of text.split(/\n {6}- /)) {
      const tool = step.search(/\b(?:npm (?:run|test)|npx|node [\w./-]+\.ts)\b/);
      if (tool === -1) continue;
      expect(step.slice(0, tool)).toContain('echo "::stop-commands::$(openssl rand -hex 16)"');
    }
  });
});
