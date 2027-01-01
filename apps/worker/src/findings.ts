import { type Finding, isFinding } from '@codewarden/findings';
import { hasHidden } from '@codewarden/text';
import type { JWTVerifyGetKey } from 'jose';
import type { Env } from './env.ts';
import { HttpError, parseJson, readBody, sha256 } from '@codewarden/http';
import { identifyUploader } from './oidc.ts';
import { findHead, saveScanRun } from './store.ts';

/** A free Worker has 10 ms of CPU time for each request, and larger uploads would need more. */
const MAX_BYTES = 256 * 1024;
const MAX_FINDINGS = 1000;

/** An AI model will read these texts. They are single lines without characters that a human cannot see. */
const isCleanLine = (text: string) => !/[\t\n]/.test(text) && !hasHidden(text);

function isPathInRepo(path: string): boolean {
  return (
    !/(?:^[a-z][a-z0-9+.-]*:)|\\/i.test(path) &&
    path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

/**
 * The normalizer in the Action already cleans the findings. A pull request can change that Action, so
 * the Worker checks everything again and refuses the whole upload when one finding is wrong.
 */
function areFindings(value: unknown): value is Finding[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_FINDINGS &&
    value.every(
      (f) =>
        isFinding(f) &&
        isCleanLine(`${f.ruleId}${f.message}${f.file}${f.packageName ?? ''}`) &&
        isPathInRepo(f.file),
    )
  );
}

export async function receiveFindings(
  request: Request,
  env: Env,
  getKey: JWTVerifyGetKey,
): Promise<Response> {
  const run = await identifyUploader(request, env, getKey);
  const body = await readBody(request, MAX_BYTES);
  const findings = parseJson(body);
  if (!areFindings(findings)) throw new HttpError(400, 'Unexpected findings');

  const result = await saveScanRun(env.DB, {
    ...run,
    bodySha256: await sha256(body),
    findingCount: findings.length,
    findings: JSON.stringify(findings),
  });
  console.log({
    door: 'findings',
    result,
    repository: run.repositoryId,
    run: run.runId,
    pr: run.prNumber,
    count: findings.length,
  });
  if (result === 'stored' && run.prNumber !== null) {
    await wakeReview(env, run.repositoryId, run.prNumber);
  }
  if (result === 'conflict') throw new HttpError(409, 'This run already sent other findings');
  return Response.json(
    { result, count: findings.length },
    { status: result === 'stored' ? 201 : 200 },
  );
}

/** The findings are stored already, and the review also looks by itself. So a problem here changes nothing. */
async function wakeReview(env: Env, repositoryId: number, pullNumber: number): Promise<void> {
  try {
    const headSha = await findHead(env.DB, repositoryId, pullNumber);
    if (headSha) await env.AGENTS.findingsArrived({ repositoryId, pullNumber, headSha });
  } catch (error) {
    console.warn({ door: 'findings', problem: String(error).slice(0, 200) });
  }
}
