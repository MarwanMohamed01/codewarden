// Usage: node tools/normalize.ts <reports folder> <folder that was scanned> <output file>
// The reports folder has one folder per tool, each with one file, as GitHub's artifacts are downloaded.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Finding, readReport, tools } from '@codewarden/findings';

const [reports, root, output] = process.argv.slice(2);
if (!reports || !root || !output) {
  throw new Error('Usage: normalize.ts <reports folder> <scanned folder> <output file>');
}

const findings: Finding[] = [];
let failed = false;
for (const tool of tools) {
  const folder = join(reports, tool);
  // SonarQube Cloud runs outside our workflow, so its report can be missing. The others cannot.
  if (tool === 'sonar' && !existsSync(folder)) {
    console.log('sonar: no report');
    continue;
  }
  try {
    const [file, ...others] = readdirSync(folder);
    if (!file || others.length > 0) throw new Error('Expected exactly one report file');
    const result = readReport(tool, readFileSync(join(folder, file), 'utf8'), root);
    findings.push(...result.findings);
    console.log(`${tool}: ${String(result.findings.length)} findings`);
    if (result.rejected.length > 0) {
      failed = true;
      const reasons = [...new Set(result.rejected)].join(', ');
      console.error(`${tool}: ${String(result.rejected.length)} results refused (${reasons})`);
    }
  } catch (error) {
    failed = true;
    // JSON.stringify keeps text from a report on one line, so it cannot give commands to GitHub.
    console.error(`${tool}: ${JSON.stringify(String(error).slice(0, 500))}`);
  }
}
writeFileSync(output, JSON.stringify(findings, null, 2) + '\n');
if (failed) process.exitCode = 1;
