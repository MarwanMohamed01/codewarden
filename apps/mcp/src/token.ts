import { importPKCS8, SignJWT } from 'jose';
import type { Access } from './definitions.ts';
import type { Env, Target } from './env.ts';
import { ToolError } from './errors.ts';
import { askGitHub, type Http } from './http-client.ts';
import { isRecord } from './json.ts';

/**
 * Gets a GitHub token for one tool call. It works for one repo only, and can either read or write pull
 * requests. It is never stored and never leaves this Worker.
 */
export async function getToken(
  env: Env,
  http: Http,
  target: Target,
  access: Access,
): Promise<string> {
  const idCard = await signIdCard(env);
  const answer = await askGitHub(
    http,
    idCard,
    'POST',
    `/app/installations/${env.GITHUB_INSTALLATION_ID}/access_tokens`,
    { repository_ids: [target.repositoryId], permissions: { pull_requests: access } },
  );
  if (!isRecord(answer) || typeof answer.token !== 'string' || !isRecord(answer.permissions)) {
    throw new ToolError('Unexpected token from GitHub');
  }
  // GitHub always adds "metadata: read". Anything else would be more than we asked for.
  const { pull_requests: pullRequests, metadata, ...others } = answer.permissions;
  if (
    pullRequests !== access ||
    (metadata !== undefined && metadata !== 'read') ||
    Object.keys(others).length > 0
  ) {
    throw new ToolError('The token from GitHub has other rights than expected');
  }
  return answer.token;
}

/** The ID card (JWT) that proves "I am this GitHub App". It can only be exchanged for tokens. */
async function signIdCard(env: Env): Promise<string> {
  if (
    !env.GITHUB_PRIVATE_KEY ||
    !env.GITHUB_CLIENT_ID ||
    !/^[1-9]\d{0,15}$/.test(env.GITHUB_INSTALLATION_ID)
  ) {
    console.error({ problem: 'The GitHub App is not configured' });
    throw new ToolError('Not configured');
  }
  const now = Math.floor(Date.now() / 1000);
  try {
    const key = await importPKCS8(env.GITHUB_PRIVATE_KEY, 'RS256');
    return await new SignJWT()
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(env.GITHUB_CLIENT_ID)
      // One minute in the past, as GitHub advises, because clocks differ.
      .setIssuedAt(now - 60)
      // GitHub allows at most 10 minutes. We use it once, at once.
      .setExpirationTime(now + 120)
      .sign(key);
  } catch {
    // The error could contain parts of the key, so it is not logged.
    console.error({ problem: 'GITHUB_PRIVATE_KEY cannot be read. Is it in PKCS#8 format?' });
    throw new ToolError('Not configured');
  }
}
