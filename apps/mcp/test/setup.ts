import { applyD1Migrations, type D1Migration, reset } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach } from 'vitest';
import type { Env } from '../src/env.ts';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- the types of Cloudflare need it
  namespace Cloudflare {
    interface Env extends McpEnv {
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
type McpEnv = Env;

beforeEach(async () => {
  await reset();
  await applyD1Migrations(env.NOTES, env.TEST_MIGRATIONS);
});
