import { env } from 'cloudflare:workers';
import { exportJWK, importJWK, importPKCS8, jwtVerify } from 'jose';
import type { Env } from '../src/env.ts';
import { serve } from '../src/server.ts';

export const REPO = 1518311130;
export const HEAD = 'a'.repeat(40);
const NAME = 'MarwanMohamed01/codewarden-sample';

const privateKey = await importPKCS8(env.GITHUB_PRIVATE_KEY ?? '', 'RS256', { extractable: true });
const { kty, n, e } = await exportJWK(privateKey);
const publicKey = await importJWK({ kty, n, e } as Parameters<typeof importJWK>[0], 'RS256');

interface Comment {
  id: number;
  body: string;
  path: string;
  line: number;
  side: string;
  commit_id: string;
  user: { login: string };
}

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  Response.json(body, { status, headers });

/** Plays GitHub. Like the real one it checks the ID card, the rights of the token and the commit. */
export class FakeGitHub {
  requests: string[] = [];
  tokenRequests: unknown[] = [];
  comments: Comment[] = [];
  reviews: { id: number; body: string; user: { login: string } }[] = [];
  repoLabels = ['codewarden: reviewed', 'codewarden: security'];
  files: unknown[] = [file('src/app.ts', '@@ -1 +1 @@\n-a\n+b')];
  pull = {
    state: 'open',
    changed_files: undefined as number | undefined,
    labels: [] as { name: string }[],
    head: { sha: HEAD, repo: { id: REPO } as { id: number } | null },
    base: { repo: { id: REPO } },
    mergeable: true as boolean | null,
    merge_commit_sha: 'd'.repeat(40) as string | null,
  };
  extraRights: Record<string, string> = {};
  /** Called first. An answer replaces the normal one. */
  trouble: (method: string, path: string) => Response | undefined = () => undefined;
  /** Stores the comment, but the answer gets lost. */
  loseAnswer = false;
  #tokens = new Map<string, string>();

  http = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.pathname + url.search;
    this.requests.push(`${request.method} ${url.pathname}`);
    if (url.origin !== 'https://api.github.com') throw new Error('Wrong address');
    const trouble = this.trouble(request.method, path);
    if (trouble) return trouble;

    const token = (request.headers.get('authorization') ?? '').replace('Bearer ', '');
    if (url.pathname === '/app/installations/42/access_tokens') {
      const { payload } = await jwtVerify(token, publicKey, { issuer: 'Iv-test' });
      if ((payload.exp ?? 0) - (payload.iat ?? 0) > 600) return json({}, 401);
      const body = await request.json<{ permissions: { pull_requests: string } }>();
      this.tokenRequests.push(body);
      const fresh = `ghs_${crypto.randomUUID()}`;
      this.#tokens.set(fresh, body.permissions.pull_requests);
      const permissions = { ...body.permissions, metadata: 'read', ...this.extraRights };
      return json({ token: fresh, permissions }, 201);
    }
    const right = this.#tokens.get(token);
    if (right === undefined) return json({ message: 'Bad credentials' }, 401);
    if (request.method !== 'GET' && right !== 'write') return json({ message: 'Forbidden' }, 403);

    switch (`${request.method} ${url.pathname}`) {
      case `GET /repos/${NAME}/pulls/7`:
        return json({ ...this.pull, changed_files: this.pull.changed_files ?? this.files.length });
      case `GET /repos/${NAME}/pulls/7/files`: {
        const size = Number(url.searchParams.get('per_page'));
        const start = (Number(url.searchParams.get('page')) - 1) * size;
        return json(this.files.slice(start, start + size));
      }
      case `GET /repos/${NAME}/pulls/7/comments`:
        return json(this.comments);
      case `POST /repos/${NAME}/pulls/7/comments`: {
        const body = await request.json<Omit<Comment, 'id' | 'user'>>();
        const id = this.comments.length + 100;
        this.comments.push({ ...body, id, user: { login: 'codewarden-marwan[bot]' } });
        if (this.loseAnswer) throw new Error('Connection lost');
        return json({ id }, 201);
      }
      case `GET /repos/${NAME}/pulls/7/reviews`: {
        const size = Number(url.searchParams.get('per_page'));
        const start = (Number(url.searchParams.get('page')) - 1) * size;
        return json(this.reviews.slice(start, start + size));
      }
      case `POST /repos/${NAME}/pulls/7/reviews`: {
        const body = await request.json<{ body: string }>();
        const id = this.reviews.length + 500;
        this.reviews.push({ ...body, id, user: { login: 'codewarden-marwan[bot]' } });
        if (this.loseAnswer) throw new Error('Connection lost');
        return json({ id });
      }
      case `POST /repos/${NAME}/issues/7/labels`: {
        const { labels } = await request.json<{ labels: string[] }>();
        this.pull.labels.push(...labels.map((name) => ({ name })));
        return json(this.pull.labels);
      }
      default: {
        const label = /\/labels\/(.+)$/.exec(url.pathname)?.[1];
        return label !== undefined && this.repoLabels.includes(decodeURIComponent(label))
          ? json({})
          : json({ message: 'Not Found' }, 404);
      }
    }
  };

  /** One of the two entrances of the real server, connected to this fake GitHub. */
  server(access: 'read' | 'write', changes: Partial<Env> = {}) {
    const use = { ...env, ...changes };
    return { fetch: (request: Request) => serve(request, access, use, this.http) };
  }
}

export function file(filename: string, patch?: string, more: object = {}) {
  return { filename, status: 'modified', additions: 1, deletions: 1, patch, ...more };
}

export const target = { repositoryId: REPO, pullNumber: 7, headSha: HEAD };
