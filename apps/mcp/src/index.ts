import { WorkerEntrypoint } from 'cloudflare:workers';
import type { Env } from './env.ts';
import { serve } from './server.ts';

const http = (request: Request) => fetch(request);

/** The entrance for reading. A caller that has only this one can never write. */
export class Read extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Promise<Response> {
    return serve(request, 'read', this.env, http);
  }
}

/** The entrance for writing. */
export class Write extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Promise<Response> {
    return serve(request, 'write', this.env, http);
  }
}

// The main entrance is closed: a caller must name one of the two above.
export default {
  fetch: () => new Response('Not found', { status: 404 }),
} satisfies ExportedHandler<Env>;
