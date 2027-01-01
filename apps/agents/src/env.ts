import type { PullRequestTarget, Server } from '@codewarden/github-tools';

/** What Cloudflare gives this Worker. The values come from wrangler.jsonc. */
export interface Env {
  /** Our notes about reviews and AI calls. */
  DB: D1Database;
  /** The database of the public Worker: pull requests and findings. We only read it. */
  INBOX: D1Database;
  /** The two entrances of the MCP server. This Worker has no key for GitHub. */
  READ: Server;
  WRITE: Server;
  AI: { run(model: string, request: object): Promise<unknown> };
  REVIEW: Workflow<PullRequestTarget>;
  REVIEWS_ENABLED: string;
}
