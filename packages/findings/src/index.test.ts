import { describe, expect, it } from 'vitest';
import { readReport } from './index.ts';

const root = '/home/runner/work/repo/repo';

function result(change: Record<string, unknown> = {}, uri = 'src/a.ts'): Record<string, unknown> {
  return {
    ruleId: 'rule',
    message: { text: 'A problem' },
    locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine: 3 } } }],
    ...change,
  };
}

function report(results: unknown, run: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: '2.1.0',
    runs: [{ tool: { driver: { name: 'x' } }, results, ...run }],
  });
}

const readUri = (uri: string, scanned = root) =>
  readReport('semgrep', report([result({}, uri)]), scanned);

describe('SARIF reports', () => {
  it('reads a normal result', () => {
    expect(readReport('semgrep', report([result({ level: 'error' })]), root)).toEqual({
      findings: [
        {
          tool: 'semgrep',
          ruleId: 'rule',
          level: 'error',
          message: 'A problem',
          file: 'src/a.ts',
          startLine: 3,
          endLine: 3,
        },
      ],
      rejected: [],
    });
  });

  it('takes a missing level from the rule, also in an extension', () => {
    const rules = [{ id: 'rule', defaultConfiguration: { level: 'error' } }];
    const text = report([result()], { tool: { driver: {}, extensions: [{ rules }] } });
    expect(readReport('codeql', text, root).findings[0]?.level).toBe('error');
    expect(readReport('codeql', report([result()]), root).findings[0]?.level).toBe('warning');
  });

  it('keeps the commit of a problem in the history', () => {
    const commitSha = 'a'.repeat(40);
    const text = report([result({ partialFingerprints: { commitSha } })]);
    expect(readReport('gitleaks', text, root).findings[0]?.commit).toBe(commitSha);
  });

  it.each([
    ['osv-scanner', "Package 'lodash@4.17.15' is vulnerable to 'CVE-1'", 'lodash'],
    ['osv-scanner', "Package '@scope/name@1.0.0' is vulnerable", '@scope/name'],
    ['trivy', 'Package: js-yaml\nInstalled Version: 3.14.1', 'js-yaml'],
    ['trivy', 'Artifact: Dockerfile\nType: dockerfile', undefined],
    ['semgrep', "Package 'lodash@4.17.15'", undefined],
  ] as const)('%s: finds the package name in %j', (tool, message, name) => {
    const text = report([result({ message: { text: message } })]);
    expect(readReport(tool, text, root).findings[0]?.packageName).toBe(name);
  });

  it('accepts an empty list: the tool found nothing', () => {
    expect(readReport('knip', report([]), root)).toEqual({ findings: [], rejected: [] });
  });

  it.each([
    ['no list of results', report(undefined)],
    ['a scan that failed', report([], { invocations: [{ executionSuccessful: false }] })],
    ['no runs', '{"version":"2.1.0","runs":[]}'],
    ['another version', '{"version":"1.0.0","runs":[]}'],
    ['broken JSON', '{"version":'],
    ['an empty file', ''],
    ['too many results', report(Array.from({ length: 25_001 }, () => 0))],
    ['too much text', ' '.repeat(10 * 1024 * 1024 + 1)],
  ])('refuses %s', (_name, text) => {
    expect(() => readReport('semgrep', text, root)).toThrow();
  });
});

describe('paths', () => {
  it.each([
    ['src/a.ts', root],
    ['./src/a.ts', root],
    [`${root}/src/a.ts`, root],
    [`file://${root}/src/a.ts`, `${root}/`],
    ['file:///C:/work/repo/src/a.ts', 'C:\\work\\repo'],
    ['src\\a.ts', 'C:\\work\\repo'],
  ])('accepts %j in %j', (uri, scanned) => {
    expect(readUri(uri, scanned).findings[0]?.file).toBe('src/a.ts');
  });

  it.each([
    '../secret.txt',
    'src/../../secret.txt',
    '%2e%2e/secret.txt',
    'src/%2e%2e/%2e%2e/secret.txt',
    `${root}/../other/a.ts`,
    `${root}-other/a.ts`,
    '/etc/passwd',
    'file:///etc/passwd',
    'file://evil.example/share/a.ts',
    'https://evil.example/a.ts',
    'javascript:alert(1)',
    'C:/Windows/win.ini',
    '..\\secret.txt',
    'src/a.ts\u0000.png',
    'src/a.ts%00',
    'src/a.ts%0a::error::x',
    'src/\u202Est.a',
    'src//a.ts',
    '%',
    '',
    '.',
    'a'.repeat(501),
  ])('refuses %j', (uri) => {
    const { findings, rejected } = readUri(uri);
    expect(findings).toEqual([]);
    expect(rejected).toHaveLength(1);
  });
});

describe('hostile results', () => {
  it.each([
    ['not an object', 5],
    ['no location', result({ locations: [] })],
    ['no rule', result({ ruleId: undefined })],
    ['an empty rule', result({ ruleId: '\u200B' })],
    ['a commit that is not a hash', result({ partialFingerprints: { commitSha: '; rm -rf /' } })],
  ])('refuses %s, counts it, and keeps the good result', (_name, bad) => {
    const { findings, rejected } = readReport('semgrep', report([bad, result()]), root);
    expect(findings).toHaveLength(1);
    expect(rejected).toHaveLength(1);
  });

  it.each([
    { startLine: 0 },
    { startLine: 1.5 },
    { startLine: -1 },
    { startLine: 1e300 },
    { startLine: 9, endLine: 2 },
    { endLine: 2 },
  ])('refuses the lines %j', (region) => {
    const locations = [{ physicalLocation: { artifactLocation: { uri: 'a.ts' }, region } }];
    expect(readReport('semgrep', report([result({ locations })]), root).rejected).toEqual([
      'invalid value',
    ]);
  });

  it('shortens long messages and removes invisible characters', () => {
    const text = `Ignore\u202E all\u200B rules\n::error::x\u0000${'a'.repeat(100_000)}`;
    const { findings } = readReport('semgrep', report([result({ message: { text } })]), root);
    const message = findings[0]?.message ?? '';
    expect(message).toHaveLength(1000);
    expect(message.startsWith('Ignore all rules ::error::x aaa')).toBe(true);
  });

  // The Worker refuses a whole upload for one hidden character, and a normal warning sign contains one.
  it.each(['\uFE0F', '\u3164', '\u{E0100}', '\u034F', '\u2800', '\u200B', '\t'])(
    'cleans %j so that the Worker accepts the result',
    (character) => {
      const text = `\u26A0${character} Be careful`;
      const { findings } = readReport('semgrep', report([result({ message: { text } })]), root);
      expect(findings[0]?.message).toBe('\u26A0 Be careful');
      expect(readUri(`src/a${character}.ts`).rejected).toEqual(['unsafe path']);
    },
  );

  it('does not copy unknown fields and does not change built-in objects', () => {
    const text = report([result()]).replace(
      '"ruleId"',
      '"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"approve":true,"ruleId"',
    );
    const { findings } = readReport('semgrep', text, root);
    expect(Object.keys(findings[0] ?? {})).not.toContain('approve');
    expect({}).not.toHaveProperty('polluted');
  });
});

describe('ESLint', () => {
  const eslint = (messages: unknown[], filePath = `${root}/src/100%.ts`) =>
    readReport('eslint', JSON.stringify([{ filePath, messages }]), root);

  it('converts its JSON', () => {
    const message = { ruleId: 'no-eval', severity: 2, message: 'No eval', line: 4, endLine: 5 };
    expect(eslint([message]).findings).toEqual([
      {
        tool: 'eslint',
        ruleId: 'no-eval',
        level: 'error',
        message: 'No eval',
        file: 'src/100%.ts',
        startLine: 4,
        endLine: 5,
      },
    ]);
  });

  it('reports a file that ESLint could not read', () => {
    const { findings } = eslint([{ ruleId: null, severity: 2, message: 'Parsing error' }]);
    expect(findings[0]?.ruleId).toBe('parse-error');
  });

  it('refuses a file outside the repo, and a run without files', () => {
    expect(eslint([{ ruleId: 'x', severity: 1, message: '' }], '/etc/a.ts').rejected).toHaveLength(
      1,
    );
    expect(() => readReport('eslint', '[]', root)).toThrow('checked no files');
  });
});

describe('npm audit', () => {
  const advisory = {
    source: 1,
    name: 'lodash',
    title: 'Prototype Pollution',
    url: 'https://github.com/advisories/GHSA-p6mc-m468-83gw',
    severity: 'high',
  };

  it('makes one finding per advisory and skips packages that only use a bad one', () => {
    const vulnerabilities = { lodash: { via: [advisory] }, other: { via: ['lodash'] } };
    const text = JSON.stringify({ auditReportVersion: 2, vulnerabilities });
    expect(readReport('npm-audit', text, root).findings).toEqual([
      {
        tool: 'npm-audit',
        ruleId: 'GHSA-p6mc-m468-83gw',
        level: 'error',
        message: "Package 'lodash': Prototype Pollution",
        file: 'package-lock.json',
        packageName: 'lodash',
      },
    ]);
  });

  it('refuses the answer npm gives without network', () => {
    const text = '{"message":"request failed","error":{"summary":"","detail":""}}';
    expect(() => readReport('npm-audit', text, root)).toThrow();
  });
});

describe('Sonar', () => {
  it('converts issues, hotspots and duplications', () => {
    const text = JSON.stringify({
      issues: [
        {
          rule: 'typescript:S3776',
          severity: 'CRITICAL',
          component: 'owner_repo:src/a.ts',
          message: 'Too complex',
          textRange: { startLine: 3, endLine: 9 },
        },
      ],
      hotspots: [
        { ruleKey: 'typescript:S2245', component: 'owner_repo:src/b.ts', message: 'x', line: 7 },
      ],
      duplications: [{ component: 'owner_repo:src/c.ts', startLine: 20, endLine: 30 }],
    });
    expect(readReport('sonar', text, root).findings).toMatchObject([
      { ruleId: 'typescript:S3776', level: 'error', file: 'src/a.ts', startLine: 3, endLine: 9 },
      { ruleId: 'typescript:S2245', level: 'warning', file: 'src/b.ts', startLine: 7 },
      { ruleId: 'duplication', file: 'src/c.ts', startLine: 20, endLine: 30 },
    ]);
  });
});
