import { generateKeyPairSync } from 'node:crypto';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

/** For the MCP server of the tests, which talks to a fake GitHub. */
const mcpSettings = {
  GITHUB_CLIENT_ID: 'Iv-test',
  GITHUB_INSTALLATION_ID: '42',
  GITHUB_PRIVATE_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 })
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString(),
  WRITES_ENABLED: 'true',
};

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
              serviceBindings: { AGENTS: () => new Response() },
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
        // The agents with the real MCP server behind them, and a fake GitHub and a fake AI.
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: './apps/agents/wrangler.jsonc' },
            remoteBindings: false,
            miniflare: {
              serviceBindings: { READ: () => new Response(), WRITE: () => new Response() },
              d1Databases: { NOTES: 'notes' },
              bindings: {
                ...mcpSettings,
                REVIEWS_ENABLED: 'true',
                GITHUB_BOT_LOGIN: 'codewarden-marwan[bot]',
                REPOSITORIES: { '1518311130': 'MarwanMohamed01/codewarden-sample' },
                TEST_MIGRATIONS: await readD1Migrations('./apps/agents/migrations'),
                INBOX_MIGRATIONS: await readD1Migrations('./apps/worker/migrations'),
                NOTES_MIGRATIONS: await readD1Migrations('./apps/mcp/migrations'),
              },
            },
          })),
        ],
        test: {
          name: 'agents',
          include: ['apps/agents/**/*.test.ts'],
          setupFiles: ['./apps/agents/test/setup.ts'],
        },
      },
      {
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: './apps/mcp/wrangler.jsonc' },
            miniflare: {
              bindings: {
                ...mcpSettings,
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
