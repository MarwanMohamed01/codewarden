# CodeWarden Threat Model (draft, M0)

Status: draft. Revised at M2 (webhooks), M3 (MCP) and M7 (guardrails).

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

## Non-goals

- Defending against a compromised Cloudflare or GitHub account.
- Guaranteeing detection of every vulnerability (the system is a reviewer aid).
- Protecting against a malicious repository owner of the repo being reviewed.

## Open questions

- OIDC vs HMAC for Action ingest (M2).
- Exact quarantine design (M7).
