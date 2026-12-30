// Usage: node tools/attack.ts <address of the Worker>
// Attacks our own Worker as a stranger would: without the webhook secret and without a token from
// GitHub. Every attack must be refused with the expected status. Attacks that need a valid signature are
// in apps/worker/test.
import { createHmac, generateKeyPairSync, sign } from 'node:crypto';

const base = process.argv[2];
if (!base) throw new Error('Usage: attack.ts <address of the Worker>');

const ISSUER = 'https://token.actions.githubusercontent.com';
const keys = (await (await fetch(`${ISSUER}/.well-known/jwks`)).json()) as {
  keys: { kid: string }[];
};
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const ref = 'refs/pull/1/merge';
const claims = {
  iss: ISSUER,
  aud: base,
  iat: now,
  nbf: now,
  exp: now + 300,
  repository: 'MarwanMohamed01/codewarden-sample',
  repository_id: '1518311130',
  run_id: '1',
  run_attempt: '1',
  event_name: 'pull_request',
  ref,
  sha: 'a'.repeat(40),
  workflow_ref: `MarwanMohamed01/codewarden-sample/.github/workflows/scan.yml@${ref}`,
};
/** A token that is perfect, except that we signed it and not GitHub. */
function forged(kid: string | undefined): string {
  const text = `${encode({ alg: 'RS256', kid })}.${encode(claims)}`;
  return `${text}.${sign('sha256', Buffer.from(text), privateKey).toString('base64url')}`;
}

const event = JSON.stringify({ action: 'opened', repository: { id: 1518311130 } });
const hmac = (secret: string) =>
  `sha256=${createHmac('sha256', secret).update(event).digest('hex')}`;
const hook = (signature?: string) => ({
  'x-github-event': 'pull_request',
  'x-github-delivery': crypto.randomUUID(),
  ...(signature === undefined ? {} : { 'x-hub-signature-256': signature }),
});
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

const attacks: [string, number, string, RequestInit][] = [
  ['webhook with GET', 405, '/webhook', {}],
  ['webhook without a signature', 401, '/webhook', { body: event, headers: hook() }],
  ['webhook with an empty secret', 401, '/webhook', { body: event, headers: hook(hmac('')) }],
  [
    'webhook with a guessed secret',
    401,
    '/webhook',
    { body: event, headers: hook(hmac('secret')) },
  ],
  ['webhook with the old SHA-1', 401, '/webhook', { body: event, headers: hook('sha1=abc') }],
  ['webhook with 2 MB', 413, '/webhook', { body: 'x'.repeat(2 ** 21), headers: hook() }],
  ['findings with GET', 405, '/findings', {}],
  ['findings without a token', 401, '/findings', { body: '[]' }],
  [
    'findings with a password',
    401,
    '/findings',
    { body: '[]', headers: { authorization: 'Basic YTpi' } },
  ],
  ['findings with a random token', 401, '/findings', { body: '[]', headers: bearer('a.b.c') }],
  [
    'findings with an unsigned token',
    401,
    '/findings',
    { body: '[]', headers: bearer(`${encode({ alg: 'none' })}.${encode(claims)}.x`) },
  ],
  [
    'findings signed by us, with the name of a real key',
    401,
    '/findings',
    { body: '[]', headers: bearer(forged(keys.keys[0]?.kid)) },
  ],
  [
    'findings signed by us, with an unknown key',
    401,
    '/findings',
    { body: '[]', headers: bearer(forged('mine')) },
  ],
  ['a path that does not exist', 404, '/admin', {}],
];

let failed = 0;
for (const [name, expected, path, init] of attacks) {
  const response = await fetch(base + path, { method: init.body ? 'POST' : 'GET', ...init });
  await response.body?.cancel();
  const ok = response.status === expected;
  if (!ok) failed++;
  console.log(`${ok ? 'refused' : 'PROBLEM'}  ${String(response.status)}  ${name}`);
}
console.log(
  `${String(attacks.length - failed)} of ${String(attacks.length)} attacks refused as expected`,
);
if (failed > 0) process.exitCode = 1;
