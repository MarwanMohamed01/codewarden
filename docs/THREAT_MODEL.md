# CodeWarden Threat Model (draft, M2)

Status: draft. M1 added the scanner pipeline, M2 the webhooks and uploads. Next: M3 (MCP) and M7 (guardrails).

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
4. Agents to GitHub: only through the scoped MCP server, never raw credentials.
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

## Non-goals

- Defending against a compromised Cloudflare or GitHub account.
- Guaranteeing detection of every vulnerability (the system is a reviewer aid).
- Protecting against a malicious repository owner of the repo being reviewed.

## Open questions

- Exact quarantine design (M7).
