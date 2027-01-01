// Usage: node tools/store-key.ts <path of the .pem file from GitHub> [name of the Worker]
// Stores the private key of the GitHub App as a secret of the MCP Worker. GitHub gives the key in PKCS#1
// format and a Worker can only read PKCS#8. The change happens in memory: no second file is written, and
// the key is never shown.
import { spawnSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [file, worker = 'codewarden-mcp'] = process.argv.slice(2);
if (!file) throw new Error('Usage: store-key.ts <path of the .pem file> [name of the Worker]');

const key = createPrivateKey(readFileSync(file));
if (key.asymmetricKeyType !== 'rsa') throw new Error('This is not an RSA key');

const publicPart = createPublicKey(key).export({ type: 'spki', format: 'der' });
const print = createHash('sha256').update(publicPart).digest('base64');
console.log(`Fingerprint, must be the same as on GitHub: SHA256:${print}`);

const wrangler = new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url);
const { status } = spawnSync(
  process.execPath,
  [
    wrangler.pathname.replace(/^\/(?=[A-Z]:)/, ''),
    'secret',
    'put',
    'GITHUB_PRIVATE_KEY',
    '--name',
    worker,
  ],
  { input: key.export({ type: 'pkcs8', format: 'pem' }), stdio: ['pipe', 'inherit', 'inherit'] },
);
process.exitCode = status ?? 1;
