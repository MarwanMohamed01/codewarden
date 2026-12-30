/**
 * Checks GitHub's `X-Hub-Signature-256` header: "sha256=" and the HMAC of the exact bytes of the body.
 * `crypto.subtle.verify` compares in constant time, so its speed does not show how close a guess was.
 */
export async function isSignedByGitHub(
  body: Uint8Array,
  header: string | null,
  secret: string,
): Promise<boolean> {
  const hex = /^sha256=([0-9a-f]{64})$/.exec(header ?? '')?.[1];
  if (hex === undefined) return false;
  const signature = Uint8Array.from({ length: 32 }, (_, i) =>
    Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16),
  );
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  return crypto.subtle.verify('HMAC', key, signature, body);
}
