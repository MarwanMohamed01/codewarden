import { generateKeyPairSync } from 'node:crypto';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          include: ['packages/**/*.test.ts', 'tools/**/*.test.ts'],
        },
      },
      {
        // These tests run inside workerd, the program that Cloudflare itself uses, with a local D1.
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: './apps/worker/wrangler.jsonc' },
            miniflare: {
              bindings: {
                GITHUB_WEBHOOK_SECRET: 'only-for-tests-only-for-tests-only-for-tests',
                TEST_MIGRATIONS: await readD1Migrations('./apps/worker/migrations'),
              },
            },
          })),
        ],
        test: {
          name: 'worker',
          include: ['apps/worker/**/*.test.ts'],
          setupFiles: ['./apps/worker/test/setup.ts'],
        },
      },
      {
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: './apps/mcp/wrangler.jsonc' },
            miniflare: {
              bindings: {
                GITHUB_CLIENT_ID: 'Iv-test',
                GITHUB_INSTALLATION_ID: '42',
                GITHUB_PRIVATE_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 })
                  .privateKey.export({ type: 'pkcs8', format: 'pem' })
                  .toString(),
                WRITES_ENABLED: 'true',
                TEST_MIGRATIONS: await readD1Migrations('./apps/mcp/migrations'),
              },
            },
          })),
        ],
        test: {
          name: 'mcp',
          include: ['apps/mcp/**/*.test.ts'],
          setupFiles: ['./apps/mcp/test/setup.ts'],
        },
      },
    ],
  },
});
