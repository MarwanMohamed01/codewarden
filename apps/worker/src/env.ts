/** What Cloudflare gives the Worker. The values come from wrangler.jsonc and `wrangler secret put`. */
export interface Env {
  DB: D1Database;
  ALLOWED_REPOSITORY_IDS: number[];
  OIDC_AUDIENCE: string;
  /** Missing when nobody has set it yet. */
  GITHUB_WEBHOOK_SECRET?: string;
}
