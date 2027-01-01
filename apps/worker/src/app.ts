import type { JWTVerifyGetKey } from 'jose';
import type { Env } from './env.ts';
import { receiveFindings } from './findings.ts';
import { HttpError } from '@codewarden/http';
import { deleteOldRows } from './store.ts';
import { receiveWebhook } from './webhook.ts';

/** `getKey` finds the public key for a token. Tests use their own keys here. */
export function createApp(getKey: JWTVerifyGetKey) {
  const doors = new Map<string, (request: Request, env: Env) => Promise<Response>>([
    ['/webhook', receiveWebhook],
    ['/findings', (request, env) => receiveFindings(request, env, getKey)],
  ]);

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const { pathname } = new URL(request.url);
      if (pathname === '/health') return Response.json({ status: 'ok' });
      const door = doors.get(pathname);
      if (!door) return new Response('Not found', { status: 404 });
      if (request.method !== 'POST') {
        return new Response('Method not allowed', { status: 405, headers: { allow: 'POST' } });
      }
      try {
        return await door(request, env);
      } catch (error) {
        if (error instanceof HttpError) {
          console.warn({ door: pathname, refused: error.status, reason: error.message });
          return Response.json({ error: error.message }, { status: error.status });
        }
        console.error({ door: pathname, problem: String(error).slice(0, 500) });
        return Response.json({ error: 'Internal error' }, { status: 500 });
      }
    },

    async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
      await deleteOldRows(env.DB, Date.now());
    },
  };
}
