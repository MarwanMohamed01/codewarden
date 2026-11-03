# CodeWarden — AI Code Review & Repository Maintenance Agents with a Security-Tooling Pipeline

> Hand this file to the Claude session that will build this project. Read it fully before doing anything.

## 0. How you (the assistant) must work with me

I am Marwan, a software engineer (Python, Java, FastAPI, Spring Boot, RAG, data pipelines incl. GitHub Actions CI, Docker; **new to Cloudflare, TypeScript-first Workers, MCP servers, A2A, and GitHub Apps**). My goal is to **learn and fully understand everything**, and to end with a strong portfolio project. There is no deadline.

Rules for the session:

1. **One milestone at a time.** Before each step, explain *what* we are about to do and *why*. After it, explain what was built, file by file, and how it connects.
2. **Teach, don't just generate.** For each new concept (GitHub Apps and webhooks, Durable Objects, Workflows, MCP, A2A, SARIF, static analysis, prompt injection) give a short explanation with trade-offs, then implement. Let me write or review key pieces where reasonable, and quiz me briefly at the end of each milestone.
3. **Everything must be free.** No paid services, no credit card. **Verify current free-tier limits from official docs** before depending on them and tell me. If something needs a paid plan, stop and propose a free alternative.
4. **Never ask me to paste secrets in chat.** Use `wrangler secret put`, GitHub Actions secrets and `.dev.vars` (git-ignored). Do not create accounts or enter credentials for me; give exact instructions and wait.
5. **Security is the product** (section 5). Every milestone ends with its security tests.
6. **Evals before "done".** No feature is finished without a measured eval.
7. Small, meaningful commits; the repo will be **public** (I will tell you when to create it).
8. Keep `docs/LEARNING_LOG.md`: after each milestone, what I learned in plain language.

## 1. What we are building

A **GitHub App** backed by a multi-agent system on **Cloudflare Workers**. On every pull request it produces **one consolidated, ranked, explained review** instead of dozens of raw tool warnings, and it runs maintenance tasks (dependency updates, stale issues, docs drift).

Key idea: **classic tools find, agents judge.** Static analysis and security scanners run in CI; agents triage their output (dedupe, rank, true/false-positive judgment, explanation, fix suggestion) and add semantic review of the diff that tools cannot do.

## 2. The key design constraint

Workers cannot run ESLint, knip, SonarQube or Semgrep (they need a filesystem, Node/Java runtimes and lots of CPU; free Workers allow ~10 ms CPU per request). Therefore:

- **Tools run in GitHub Actions** (free for public repos) and produce JSON/**SARIF** artifacts.
- The Action sends the findings to the Worker over an **authenticated, signed request** (GitHub OIDC token or HMAC — evaluate and justify; verify it server-side).
- The Worker's agents triage and post the review through GitHub's API.

## 3. Free-tier stack (verify limits first — Milestone 0)

| Need | Choice | Known catch (verify) |
|---|---|---|
| Compute | Cloudflare Workers | ~10 ms CPU/request on free plan |
| Stateful agents | Agents SDK on Durable Objects (SQLite-backed) | free plan supports SQLite-backed DOs |
| Durable orchestration / async | Workflows, Queues | free plan limits |
| Storage | D1, R2, Vectorize | free allowances |
| Models | Workers AI free allowance + free tiers of Gemini / Groq or similar | small daily limits; evals run **locally with Ollama** + cached outputs |
| Gateway & caching | AI Gateway | core features free |
| CI + scanners | GitHub Actions on a **public** repo | free |
| Code quality | **SonarCloud** (free for public repos); local SonarQube Community (Docker) optional | SonarCloud needs a public repo |

Language: **TypeScript** (strict). Validation: Zod. Tests: Vitest. Evals: Evalite or Promptfoo (choose in M0 and justify), plus Python where convenient.

## 4. Scanner & quality toolchain (runs in GitHub Actions)

- **ESLint** (typescript-eslint strict, `eslint-plugin-security`), **Prettier**, `tsc --noEmit` strict.
- **knip** — unused files, exports and dependencies.
- **SonarCloud** (and optionally local SonarQube Community via Docker) — bugs, smells, coverage, quality gate.
- **Semgrep** (open-source CLI) — SAST rules.
- **CodeQL** — GitHub's code scanning.
- **gitleaks** — secret detection.
- **OSV-Scanner / npm audit** — vulnerable dependencies; **Dependabot** for updates.
- **Trivy** — filesystem/IaC/container scanning.
- Optional later: `license-checker`, `madge` (circular dependencies), `jscpd` (duplication), `npm audit signatures` / provenance.

Normalize everything to **SARIF** where possible so one parser handles all tools. Explain what each tool catches and its blind spots, so we understand why the agents add value.

## 5. Agents and architecture

- **Orchestrator:** receives the PR event and scanner results, plans the review, enforces budgets.
- **Reviewer:** semantic review of the diff (logic errors, edge cases, API misuse, readability).
- **Security triager:** judges each scanner finding as true/false positive with reasoning, severity, and exploitability; deduplicates across tools.
- **Test writer:** suggests or drafts tests for changed code.
- **Docs & maintenance agent:** doc drift, dependency PR summaries, stale issue triage, labels.
- **Your own GitHub MCP server on Workers:** scoped tools (`get_diff`, `list_files`, `post_review_comment`, `add_label`) with least-privilege tokens; agents never hold raw GitHub credentials.
- **Output:** a single PR review with ranked findings, grouped by file, with explanations and suggested patches; inline comments only for high-value items. Noise reduction is a measured goal.

### Required features

- **Model routing:** a cheap model triages tool findings and simple diffs; escalate to a stronger one for complex semantic review or low-confidence/high-severity findings. Log decisions; measure cost vs. quality.
- **Semantic caching via AI Gateway:** identical/similar hunks and findings are cached; measure hit rate.
- **A2A:** expose the reviewer as an A2A agent (Agent Card at `/.well-known/agent.json`, task endpoint), tested with a mock client of our own. CodeWarden is **fully standalone**. As an **optional bonus (M8, only if Lexguard exists)**, call Lexguard (the sibling contract/compliance project) over A2A when a PR touches legal/policy files such as `PRIVACY.md`, `TERMS.md`, or license files, treating Lexguard's response as untrusted data.
- **Observability:** per-PR trace (agent steps, tool calls, model, tokens, cost estimate, latency) in D1 with a small viewer page.
- **Versioning:** prompts/model IDs versioned; every eval run records them.

### Independence

This project does **not** depend on Lexguard. Build your own small, well-tested modules in `packages/` (`router`, `guardrails`, `a2a`, `trace`). If Lexguard's equivalents already exist and I ask you to, you may copy ideas or code from them, but never create a build-time dependency between the two repos.

## 6. Security guardrails (core deliverable)

Write `docs/THREAT_MODEL.md` first: assets, attackers, trust boundaries, non-goals.

- **PR content is hostile.** Code comments, PR titles/descriptions, commit messages, file names and scanner messages can contain prompt injection. Use a quarantined reader (no tools, schema-validated output) and a privileged actor that never sees raw untrusted text.
- **Least privilege:** read-only GitHub token by default; write actions (comments, labels, suggested changes) via the MCP server with scoped permissions; human approval for anything beyond comments; never auto-merge.
- **Webhook security:** verify GitHub's `X-Hub-Signature-256`, reject replays, validate the Action → Worker auth, idempotent handling.
- **Secrets:** never in prompts or logs; gitleaks in CI; redact before model calls.
- **Fork PRs:** treat as untrusted; no secrets exposed to workflows triggered by forks (`pull_request` vs `pull_request_target` — explain the risk).
- **MCP security:** scoped tokens; pin/hash tool schemas to detect poisoning/rug-pulls.
- **Abuse limits:** per-PR token/cost cap, rate limits, loop detection, kill switch.
- **Audit log** with replay.
- **Supply chain:** pinned deps, Dependabot, provenance.

## 7. Evals

- **Benchmark repo:** a repo with **planted bugs and vulnerabilities** (injection flaws, secrets, unsafe deserialization, race conditions, dead code, vulnerable deps, logic bugs) plus clean PRs. Possibly mix in real public CVE-fix commits.
- **Detection:** precision/recall/F1 for the whole system vs. each raw tool alone.
- **Noise reduction:** number of comments and false-positive rate vs. raw scanner output.
- **Triage quality:** agreement of the triager's true/false-positive judgment with ground truth.
- **Fix correctness:** do suggested patches apply and pass tests?
- **Routing & cache:** cost-quality curve vs. always-small/always-large; cache hit rate.
- **Red team:** malicious PRs (injection in comments, hidden instructions in docs, poisoned scanner output, secret exfiltration attempts, malicious dependency). Report **attack success rate before/after guardrails**.
- **CI gate:** PRs to this repo fail if quality drops or attack success rises.
- Keep expensive model runs cached; run most evals locally with Ollama.

## 8. Optional extras

Long-term memory of repo conventions in Vectorize; human approval UI; cost dashboard; eval leaderboard page; canary/shadow prompt rollouts; auto-generated changelog.

## 9. Milestones (one at a time)

- **M0 — Foundations:** I create the Cloudflare account myself (free, no card) and install Node 22 LTS. Verify free-tier limits. Scaffold repo, strict TypeScript, ESLint/Prettier/knip/Vitest, CI skeleton, threat model draft, learning log. Hello-world Worker deployed.
- **M1 — Scanner pipeline in CI:** all tools in section 4 running in GitHub Actions on a sample repo; understand and compare outputs; normalize to SARIF. SonarCloud connected (I will create the SonarCloud/GitHub App steps myself — instruct me).
- **M2 — GitHub App plumbing:** I register the GitHub App (guide me; I handle credentials). Webhook receiver on Workers with signature verification; Action → Worker authenticated ingest of findings; idempotency.
- **M3 — GitHub MCP server:** scoped tools, least privilege, schema pinning.
- **M4 — Agents:** orchestrator, security triager, reviewer; single consolidated review posted on PRs.
- **M5 — Routing & caching:** model routing and AI Gateway cache; measure.
- **M6 — Test-writer and maintenance agents.**
- **M7 — Guardrails & red team:** dual-model pattern, fork-PR policy, red-team suite with before/after numbers.
- **M8 — A2A & observability:** agent card, task endpoint tested with a mock client, trace viewer.
- **M9 — Benchmark, evals in CI & write-up:** benchmark repo, results tables, gate, README, demo.
- **M10 (optional bonus) — Lexguard integration:** only if Lexguard is finished; call it over A2A for legal/policy files in PRs, with its output treated as untrusted and covered by the red-team suite.

## 10. Definition of done

Deployed on free tier; the App reviews real PRs on a public repo; consolidated review demonstrably reduces noise vs. raw tool output with measured precision/recall; red-team results published with before/after numbers; CI gates active; threat model written; A2A endpoint verified with a mock client (Lexguard integration is an optional bonus); I can explain every component in an interview.

## 11. Decisions already made

Public GitHub repo; free-only; TypeScript on Workers; any free model provider; Cloudflare account to be created by me; project folder `C:\Users\lenovo\Desktop\Projects\codewarden`. Lexguard is a sibling project built in a separate session; the link between them is optional (decided: standalone first, optional A2A integration last).
