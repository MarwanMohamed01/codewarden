import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { deleteOldRows, KEEP_DAYS } from '../src/store.ts';
import { app, post, rows } from './helpers.ts';

const get = (path: string) => app.fetch(new Request(`https://x.test${path}`), env);

describe('app', () => {
  it('answers /health', async () => {
    const res = await get('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('knows no other paths', async () => {
    expect((await get('/nope')).status).toBe(404);
    expect((await get('/constructor')).status).toBe(404);
  });

  it.each(['/webhook', '/findings'])('%s only accepts POST', async (path) => {
    expect((await get(path)).status).toBe(405);
  });

  it('does not show details when something breaks', async () => {
    const broken = { ...env, GITHUB_WEBHOOK_SECRET: 5 as unknown as string };
    Object.defineProperty(broken, 'GITHUB_WEBHOOK_SECRET', {
      get: () => {
        throw new Error('private detail');
      },
    });
    const res = await post('/webhook', '{}', {}, broken);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('private');
  });

  it('deletes old messages and findings, but keeps new ones', async () => {
    const now = Date.now();
    const old = now - (KEEP_DAYS + 1) * 24 * 60 * 60 * 1000;
    for (const [i, time] of [old, now].entries()) {
      await env.DB.prepare(`INSERT INTO deliveries VALUES (?, 'x', ?)`).bind(String(i), time).run();
      await env.DB.prepare(
        `INSERT INTO scan_runs VALUES (1, ?, 1, 'push', NULL, 'x', 'x', 0, '[]', ?)`,
      )
        .bind(i, time)
        .run();
    }
    await deleteOldRows(env.DB, now);
    expect(await rows('deliveries')).toMatchObject([{ body_sha256: '1' }]);
    expect(await rows('scan_runs')).toMatchObject([{ run_id: 1 }]);
  });
});
