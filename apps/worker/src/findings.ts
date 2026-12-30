import { findingSchema } from '@codewarden/findings';
import type { JWTVerifyGetKey } from 'jose';
import { z } from 'zod';
import type { Env } from './env.ts';
import { HttpError, parseJson, readBody, sha256 } from './http.ts';
import { identifyUploader } from './oidc.ts';
import { saveScanRun } from './store.ts';

const MAX_BYTES = 512 * 1024;
const MAX_FINDINGS = 2000;

/** Control and invisible characters can hide text from a human but not from an AI model. */
const hidden = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u;

function isPathInRepo(path: string): boolean {
  return (
    !/^[a-z][a-z0-9+.-]*:|\\/i.test(path) &&
    path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

/**
 * The normalizer in the Action already cleans the findings. A pull request can change that Action, so
 * the Worker checks everything again and refuses the whole upload when one finding is wrong.
 */
const uploadSchema = z
  .array(
    findingSchema
      .refine((f) => !hidden.test(`${f.ruleId}${f.message}${f.file}${f.packageName ?? ''}`))
      .refine((f) => isPathInRepo(f.file)),
  )
  .max(MAX_FINDINGS);

export async function receiveFindings(
  request: Request,
  env: Env,
  getKey: JWTVerifyGetKey,
): Promise<Response> {
  const run = await identifyUploader(request, env, getKey);
  const body = await readBody(request, MAX_BYTES);
  const findings = uploadSchema.safeParse(parseJson(body));
  if (!findings.success) throw new HttpError(400, 'Unexpected findings');

  const result = await saveScanRun(env.DB, {
    ...run,
    bodySha256: await sha256(body),
    findingCount: findings.data.length,
    findings: JSON.stringify(findings.data),
  });
  console.log({
    door: 'findings',
    result,
    repository: run.repositoryId,
    run: run.runId,
    pr: run.prNumber,
    count: findings.data.length,
  });
  if (result === 'conflict') throw new HttpError(409, 'This run already sent other findings');
  return Response.json(
    { result, count: findings.data.length },
    { status: result === 'stored' ? 201 : 200 },
  );
}
