import { ToolError } from './errors.ts';

export type Http = (request: Request) => Promise<Response>;

const TIMEOUT_MS = 10_000;
/** One page of 100 changed files stays below this. */
const MAX_ANSWER_LENGTH = 2 * 1024 * 1024;

/**
 * Sends one request to GitHub and returns the JSON of a good answer. Only this package's own code calls
 * it, with fixed addresses. No tool can pass an address or a method.
 */
export async function askGitHub(
  http: Http,
  token: string,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<unknown> {
  let response: Response;
  let text: string;
  try {
    response = await http(
      new Request(`https://api.github.com${path}`, {
        method,
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'user-agent': 'codewarden-mcp',
          'x-github-api-version': '2026-03-10',
        },
        // A redirect means that the repo was moved or renamed, so the address is not what we allowed.
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    text = await readText(response);
  } catch (error) {
    if (error instanceof ToolError) throw error;
    throw new ToolError('GitHub did not answer', { uncertain: true });
  }
  if (response.ok) {
    try {
      return JSON.parse(text);
    } catch {
      throw new ToolError('Unexpected answer from GitHub', { uncertain: true });
    }
  }
  console.warn({ github: response.status, method, path });
  const wait = secondsToWait(response, text);
  if (wait !== undefined) {
    throw new ToolError('GitHub asks us to slow down', { retryAfterSeconds: wait });
  }
  if (response.status >= 500) throw new ToolError('GitHub has a problem', { uncertain: true });
  throw new ToolError(`GitHub refused the request (${String(response.status)})`);
}

/**
 * Reads the answer in one go, which needs less CPU time than piece by piece. That is safe here: GitHub
 * itself never sends more than 1 MB of diff for a pull request.
 */
async function readText(response: Response): Promise<string> {
  const announced = Number(response.headers.get('content-length') ?? 0);
  const text = announced > MAX_ANSWER_LENGTH ? undefined : await response.text();
  if (text === undefined || text.length > MAX_ANSWER_LENGTH) {
    throw new ToolError('The answer of GitHub is too large', { uncertain: true });
  }
  return text;
}

/** GitHub uses 403 and 429 for its limits, but 403 also means "no permission". */
function secondsToWait(response: Response, text: string): number | undefined {
  if (response.status !== 403 && response.status !== 429) return undefined;
  const after = Number(response.headers.get('retry-after') ?? Number.NaN);
  if (after >= 0) return Math.ceil(after);
  if (response.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(response.headers.get('x-ratelimit-reset') ?? Number.NaN);
    if (reset > 0) return Math.max(1, Math.ceil(reset - Date.now() / 1000));
  }
  // The documentation says to wait at least one minute when there is no header.
  return response.status === 429 || /rate limit/i.test(text) ? 60 : undefined;
}
