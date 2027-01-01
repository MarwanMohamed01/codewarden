import { env } from 'cloudflare:workers';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from '../src/app.ts';
import type { Env } from '../src/env.ts';

export const REPO = 1518311130;
const NAME = 'MarwanMohamed01/codewarden-sample';

/** Plays GitHub: we own this key pair, and the app under test trusts its public half. */
const github = await generateKeyPair('RS256', { extractable: true });
const jwk = { ...(await exportJWK(github.publicKey)), kid: 'test', alg: 'RS256' };
export const app = createApp(createLocalJWKSet({ keys: [jwk] }));

/** Plays the private Worker with the agents, and notes what it is asked for. */
export const agents = {
  calls: [] as [string, object][],
  isBroken: false,
  note(name: string, commit: object) {
    this.calls.push([name, commit]);
    return this.isBroken ? Promise.reject(new Error('down')) : Promise.resolve('');
  },
};
const AGENTS: Env['AGENTS'] = {
  start: (commit) => agents.note('start', commit),
  findingsArrived: async (commit) => {
    await agents.note('findingsArrived', commit);
  },
};

export function post(
  path: string,
  body: BodyInit,
  headers: HeadersInit,
  use: Omit<Env, 'AGENTS'> = env,
) {
  const request = new Request(`https://x.test${path}`, { method: 'POST', body, headers });
  // Not a copy: one test uses settings that break when they are read.
  return app.fetch(request, Object.create(use, { AGENTS: { value: AGENTS } }) as Env);
}

export async function rows(table: 'deliveries' | 'pull_requests' | 'scan_runs') {
  return (await env.DB.prepare(`SELECT * FROM ${table}`).all()).results;
}

export async function sign(body: string, secret = env.GITHUB_WEBHOOK_SECRET ?? '') {
  const text = new TextEncoder();
  const algorithm = { name: 'HMAC', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('raw', text.encode(secret), algorithm, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(body)));
  return `sha256=${Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export const claims = {
  repository: NAME,
  repository_id: String(REPO),
  run_id: '1001',
  run_attempt: '1',
  event_name: 'pull_request',
  ref: 'refs/pull/7/merge',
  sha: 'a'.repeat(40),
  workflow_ref: `${NAME}/.github/workflows/scan.yml@refs/pull/7/merge`,
};

interface TokenOptions {
  issuer?: string;
  audience?: string;
  issuedAt?: number;
  expiresAt?: number;
  key?: CryptoKey;
}

export function token(changes: Record<string, unknown> = {}, options: TokenOptions = {}) {
  const now = Math.floor(Date.now() / 1000);
  const issuedAt = options.issuedAt ?? now;
  return new SignJWT({ ...claims, ...changes })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuer(options.issuer ?? 'https://token.actions.githubusercontent.com')
    .setAudience(options.audience ?? env.OIDC_AUDIENCE)
    .setIssuedAt(issuedAt)
    .setNotBefore(issuedAt)
    .setExpirationTime(options.expiresAt ?? issuedAt + 300)
    .sign(options.key ?? github.privateKey);
}
