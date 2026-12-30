# CodeWarden Threat Model (draft, M1)

Status: draft. M1 added the scanner pipeline. Revised at M2 (webhooks), M3 (MCP) and M7 (guardrails).

## Assets

- GitHub App private key and installation tokens (can act on repos).
- Webhook secret and the Action-to-Worker auth credential.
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
2. GitHub Action to Worker (findings): authenticated by OIDC token or HMAC (decided in M2).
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
  report "nothing found". The job has no secrets to steal, but its result cannot be trusted. M2 must
  treat findings from a PR as claims by its author, and must not say "safe" because a list is empty.
- Semgrep's rules and the vulnerability databases are downloaded on every run and are not pinned.
- CodeWarden's own `ci.yml` does not turn GitHub commands off yet, so a PR could print a fake error there.
- A real PR from a fork was not tried, because it needs a second GitHub account.

## Non-goals

- Defending against a compromised Cloudflare or GitHub account.
- Guaranteeing detection of every vulnerability (the system is a reviewer aid).
- Protecting against a malicious repository owner of the repo being reviewed.

## Open questions

- OIDC vs HMAC for Action ingest (M2).
- Exact quarantine design (M7).
