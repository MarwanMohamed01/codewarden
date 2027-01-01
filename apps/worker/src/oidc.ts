import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';
import type { Env } from './env.ts';
import { HttpError } from '@codewarden/http';

const ISSUER = 'https://token.actions.githubusercontent.com';
const WORKFLOW = '.github/workflows/scan.yml';
const MAX_TOKEN_LENGTH = 10_000;

/** GitHub's public keys. They are downloaded when first needed and then kept for a few minutes. */
export const gitHubKeys: JWTVerifyGetKey = createRemoteJWKSet(
  new URL(`${ISSUER}/.well-known/jwks`),
);

const numeric = z
  .string()
  .regex(/^[1-9]\d{0,15}$/)
  .transform(Number)
  .pipe(z.int());

const claimsSchema = z.object({
  repository: z.string().max(200),
  repository_id: numeric,
  run_id: numeric,
  run_attempt: numeric,
  event_name: z.enum(['push', 'pull_request', 'workflow_dispatch']),
  ref: z.string().max(500),
  sha: z.string().regex(/^[0-9a-f]{40}$/),
  workflow_ref: z.string().max(1000),
});

export interface Uploader {
  repositoryId: number;
  runId: number;
  runAttempt: number;
  event: string;
  /** Null for a scan of the main branch. */
  prNumber: number | null;
  sha: string;
}

/**
 * Checks the token of a GitHub Actions job and says which run it belongs to. All facts about the run
 * come from here, because GitHub signed them. The upload itself cannot claim to be another run.
 */
export async function identifyUploader(
  request: Request,
  env: Env,
  getKey: JWTVerifyGetKey,
): Promise<Uploader> {
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(
    request.headers.get('authorization') ?? '',
  )?.[1];
  if (token === undefined || token.length > MAX_TOKEN_LENGTH) throw new HttpError(401, 'No token');

  const claims = claimsSchema.safeParse(await verify(token, env.OIDC_AUDIENCE, getKey));
  if (!claims.success) throw new HttpError(403, 'Run not allowed');
  const c = claims.data;

  const prNumber = /^refs\/pull\/([1-9]\d{0,9})\/merge$/.exec(c.ref)?.[1];
  const rightRef = c.event_name === 'pull_request' ? prNumber : c.ref === 'refs/heads/main';
  if (
    !env.ALLOWED_REPOSITORY_IDS.includes(c.repository_id) ||
    c.workflow_ref !== `${c.repository}/${WORKFLOW}@${c.ref}` ||
    !rightRef
  ) {
    throw new HttpError(403, 'Run not allowed');
  }
  return {
    repositoryId: c.repository_id,
    runId: c.run_id,
    runAttempt: c.run_attempt,
    event: c.event_name,
    prNumber: prNumber === undefined ? null : Number(prNumber),
    sha: c.sha,
  };
}

async function verify(token: string, audience: string, getKey: JWTVerifyGetKey): Promise<unknown> {
  try {
    const { payload } = await jwtVerify(token, getKey, {
      issuer: ISSUER,
      audience,
      // Never let the token choose how it is checked.
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'iat', 'nbf'],
      maxTokenAge: '15 minutes',
      clockTolerance: 30,
    });
    return payload;
  } catch (error) {
    // A download problem is not the fault of the sender, who may try again.
    const ours =
      !(error instanceof errors.JOSEError) ||
      ['ERR_JOSE_GENERIC', 'ERR_JWKS_TIMEOUT', 'ERR_JWKS_INVALID'].includes(error.code);
    if (ours) {
      console.error({ door: 'findings', problem: 'Cannot read the keys of GitHub' });
      throw new HttpError(503, 'Try again later');
    }
    throw new HttpError(401, 'Bad token');
  }
}
