/** What Cloudflare gives this Worker. The values come from wrangler.jsonc and `wrangler secret put`. */
export interface Env {
  NOTES: D1Database;
  /** Repository id to "owner/name". */
  REPOSITORIES: Record<string, string>;
  GITHUB_CLIENT_ID: string;
  GITHUB_INSTALLATION_ID: string;
  GITHUB_BOT_LOGIN: string;
  WRITES_ENABLED: string;
  /** Missing when nobody has set it yet. */
  GITHUB_PRIVATE_KEY?: string;
}

/**
 * What a caller may work on. It comes from the address our own code calls, never from the arguments of a
 * tool, because an AI model chooses those.
 */
export interface Target {
  repositoryId: number;
  /** "owner/name" */
  repository: string;
  pullNumber: number;
  /** The commit that was reviewed. The tools refuse to work when the pull request has moved on. */
  headSha: string;
}
