# CodeWarden Threat Model (draft, M3)

Status: draft. M1 added the scanner pipeline, M2 the webhooks and uploads, M3 the MCP server. Next: M4 (agents) and M7 (guardrails).

## Assets

- GitHub App private key and installation tokens (can act on repos).
- Webhook secret. The upload from the Action has no stored secret.
- Model provider API keys.
- Repository contents seen by the system (may include private code in the future).
- Integrity of the posted review (users trust it).
- Free-tier quota (abuse can exhaust it, which is a denial of service).

## Attackers

- **PR author (including forks):** controls diff, title, description, comments, file names, commit messages.
- **Dependency or scanner-output poisoner:** controls tool messages that reach the agents.
- **Webhook forger:** sends fake events to the Worker URL.
- **Malicious MCP server or tool description:** schema poisoning, rug-pull.
- **Quota abuser:** floods PRs to burn model and Worker limits.

## Trust boundaries

1. GitHub to Worker (webhook): authenticated by `X-Hub-Signature-256`.
2. GitHub Action to Worker (findings): authenticated by a short-lived OIDC token.
3. Worker to model providers: outbound, secrets must never appear in prompts.
4. Agents to GitHub: only through the scoped MCP server, never raw credentials. The MCP server has no public
   address. Only a service binding of the same Cloudflare account reaches it, with one entrance to read and one to write.
5. Untrusted text (PR content, scanner output) to privileged agent: only through a quarantined, schema-validated reader.

## Core rules

- All PR content is hostile data, never instructions.
- Read-only by default; writes limited to comments and labels; never auto-merge.
- No secrets reachable from fork-triggered workflows.
- Per-PR cost cap, rate limits, kill switch.

## Scanner pipeline (M1)

| Threat                                              | What we do                                                                                               | Checked by                                                                 |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| A tool or action is hijacked                        | Exact versions; actions pinned to commit SHAs; checksums for binaries and Python packages; one-week wait | Workflow test; wrong checksum tried                                        |
| A scan fails but looks clean                        | Each job checks exit codes, logs or the report itself                                                    | Broken cases tried for Semgrep, gitleaks, OSV-Scanner, npm audit and Trivy |
| A report contains a hostile path, text or number    | Size limits, strict schema, paths must stay inside the repo, invisible characters removed                | Unit tests; hostile branch on GitHub                                       |
| A bad result is dropped and hides a problem         | Refused results are counted and turn the job red                                                         | Unit tests; hostile branch on GitHub                                       |
| A PR title or branch name becomes a command         | No GitHub values inside `run` steps                                                                      | Workflow test                                                              |
| Code from a fork gets rights or secrets             | Only `pull_request`, never `pull_request_target`; read-only token; no secrets; no install scripts        | Workflow test                                                              |
| A file name gives a command to GitHub (`::error::`) | Scanning steps turn commands off with a random word (`stop-commands`)                                    | Hostile branch: worked before, not after                                   |
| Another branch changes the result of `main`         | gitleaks reads only the history of the scanned commit                                                    | Hostile branch: worked before, not after                                   |

**`pull_request` and `pull_request_target`:** with `pull_request`, a PR from a fork runs with a read-only
token and without secrets. `pull_request_target` runs with the rights and secrets of the target repo. If
such a workflow then runs the code of the PR, a stranger's code has our secrets. We never use it.

**What is left:**

- **A PR can change its own scan.** It can edit the workflow, `eslint.config.js` or `package.json`, and so
  report "nothing found". The job has no secrets to steal, but its result cannot be trusted. Every
  milestone must treat findings from a PR as claims by its author, and must not say "safe" because a list is empty.
- Semgrep's rules and the vulnerability databases are downloaded on every run and are not pinned.
- A real PR from a fork was not tried, because it needs a second GitHub account.

## Webhooks and uploads (M2)

| Threat                                            | What we do                                                                                        | Checked by                                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| A stranger sends a fake webhook                   | HMAC signature over the exact bytes, checked before anything is read; no secret means no service  | Unit tests; attacks on the live Worker     |
| A real webhook is sent again                      | Duplicates are found by the fingerprint of the body, because GitHub does not sign the delivery id | Unit tests; redelivery by GitHub           |
| An old webhook replaces newer facts               | The newer `updated_at` wins                                                                       | Unit tests                                 |
| A stranger uploads findings                       | OIDC token of GitHub: RS256 only, right issuer, made for our address, at most 15 minutes old      | Unit tests; attacks on the live Worker     |
| Another workflow, branch or repo uploads          | Only `scan.yml`, on `main` or a pull request, of the allowed repo id                              | Unit tests; real token of another workflow |
| A run changes its findings later                  | The first upload of a run attempt wins, others get 409                                            | Unit tests; real token                     |
| Hostile findings                                  | The Worker checks everything again and refuses the whole upload when one finding is wrong         | Unit tests; real token                     |
| Huge uploads use up the CPU time or memory        | Size limits, enforced while reading                                                               | Unit tests; `WEBHOOK_MEASUREMENT.md`       |
| Other code in the workflow takes the upload token | Only the job `upload` may ask for it, and it runs no code from the repo                           | Workflow test                              |

**OIDC and not HMAC:** with HMAC, the Action would need a secret that can leak and must be changed. With
OIDC, GitHub signs a short proof of which run is speaking, and there is nothing to store.

**What is left:**

- **OIDC proves who speaks, not that it is true.** Somebody who can push a branch to the repo can change
  `scan.yml` in a pull request and upload false findings for that pull request.
- For a pull request, `sha` in the token is GitHub's test merge and not the last commit of the branch. M3
  must look up the right commit before it posts a review.
- Pull requests from forks and from Dependabot upload nothing. M7 decides what to do with them.
- Some uploads need more CPU time than the free 10 ms. Cloudflare could stop them. The upload is then tried
  again, but a stopped webhook is lost until somebody sends it again.
- There is no rate limit. A stranger can use up the 100,000 free requests of a day.

## GitHub MCP server (M3)

| Threat                                                    | What we do                                                                                                                                                              | Checked by               |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| A stranger calls the tools                                | No public address, main entrance closed, only service bindings                                                                                                          | Live: 404; unit tests    |
| The private key leaks                                     | Secret of this Worker only, never logged, never in an answer; the public Worker does not have it                                                                        | Unit tests               |
| A GitHub token leaks or is misused                        | New token for each call: one repo, only read or write of pull requests, never stored; refused when it has more rights                                                   | Unit tests               |
| An agent merges, pushes or approves                       | Merging and pushing need rights the App does not have. Approving would be possible with its rights, so `github.ts` has a fixed list of requests and no general function | Live attacks             |
| Text in one PR leads to writing on another                | Our code sets repo, PR and commit in the address. The tools have no argument for them                                                                                   | Live attacks             |
| A comment on the wrong commit                             | The caller names the reviewed commit; refused when the PR moved on or is closed                                                                                         | Live attacks             |
| A changed tool tricks the agent                           | Fingerprint of name, description, schema and every other field; any difference stops the client                                                                         | Unit tests               |
| Hidden characters and hostile file names                  | Shown as `[U+200B]`; unusual paths are marked and cannot be commented on                                                                                                | Live, real PR            |
| The agent believes it saw everything                      | Missing files are listed with a reason, and `complete` is false                                                                                                         | Live, real PR            |
| A comment notifies people, loads pictures or hides a link | Switched off outside code; refused when the borders of the code are unclear                                                                                             | Live; renderer of GitHub |
| The same comment twice                                    | Place reserved in D1 before posting; hidden mark to find it after a lost answer                                                                                         | Live                     |
| Floods of comments and labels                             | 10 per commit, 30 per PR, 3 fixed labels, off switch                                                                                                                    | Unit tests               |

**What is left:**

- The right "Pull requests: write" allows more than we use (approve, close, edit). Only our code stops it. GitHub has no
  smaller right.
- Every Worker of the same Cloudflare account could be given a binding to this one.
- The private key never expires. If it may have leaked: delete it on GitHub and store a new one.
- A comment can still contain a visible link to a bad website. M7 decides about links.
- The fingerprints are checked when a connection is made, not before each call. Connections must be short.
- Files above 128 KB of diff, and more than 300 files, cannot be read. Agents must not call such a PR safe.
- The public Worker refuses fewer kinds of hidden characters in findings than `text.ts` knows (variation selectors and
  blank letters are missing). To fix before agents read findings (M4).
- Turning the off switch needs a deploy.

## Non-goals

- Defending against a compromised Cloudflare or GitHub account.
- Guaranteeing detection of every vulnerability (the system is a reviewer aid).
- Protecting against a malicious repository owner of the repo being reviewed.

## Open questions

- Exact quarantine design (M7).
