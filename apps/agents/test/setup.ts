import { applyD1Migrations, type D1Migration, reset } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach } from 'vitest';
import type { Env } from '../src/env.ts';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- the types of Cloudflare need it
  namespace Cloudflare {
    interface Env extends AgentsEnv {
      INBOX_MIGRATIONS: D1Migration[];
      NOTES_MIGRATIONS: D1Migration[];
    }
  }
}
type AgentsEnv = Env;

beforeEach(async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await applyD1Migrations(env.INBOX, env.INBOX_MIGRATIONS);
  await applyD1Migrations(env.NOTES, env.NOTES_MIGRATIONS);
});
