interface Commit {
  repositoryId: number;
  pullNumber: number;
  headSha: string;
}

/** What Cloudflare gives the Worker. The values come from wrangler.jsonc and `wrangler secret put`. */
export interface Env {
  DB: D1Database;
  ALLOWED_REPOSITORY_IDS: number[];
  OIDC_AUDIENCE: string;
  /** The private Worker with the AI agents. This is all we can ask it for. */
  AGENTS: {
    start(commit: Commit): Promise<string>;
    findingsArrived(commit: Commit): Promise<void>;
  };
  /** Missing when nobody has set it yet. */
  GITHUB_WEBHOOK_SECRET?: string;
}
