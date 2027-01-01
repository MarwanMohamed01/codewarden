import { connect, pins, type PullRequestTarget, type Server } from '@codewarden/github-tools';

interface Env {
  READ: Server;
  WRITE: Server;
}

interface Call {
  access: 'read' | 'write';
  target: PullRequestTarget;
  tool: string;
  args: Record<string, unknown>;
}

/**
 * POST / with a `Call` uses the pinned client, as the agents will do. POST /read/... and /write/... send the
 * message as it is, for attacks.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const entrance = /^\/(read|write)(\/.*)$/.exec(url.pathname);
    if (entrance?.[2] !== undefined) {
      const server = entrance[1] === 'read' ? env.READ : env.WRITE;
      return server.fetch(new Request(`https://x${entrance[2]}${url.search}`, request));
    }
    const { access, target, tool, args } = await request.json<Call>();
    const [server, expected] = access === 'read' ? [env.READ, pins.read] : [env.WRITE, pins.write];
    try {
      return Response.json(await (await connect(server, target, expected)).call(tool, args));
    } catch (error) {
      return Response.json({ refused: String(error) }, { status: 502 });
    }
  },
};
