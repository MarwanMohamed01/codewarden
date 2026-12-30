# Scanner choices

Checked in official sources on 2026-12-30 (M1 step 2). Nothing here is installed in CI yet.
Before raising a version: check its advisories, wait about one week, and update the SHA or checksum.

## Versions to use

| Tool            | Version            | Released     | How we run it                   | Licence                                      | SARIF                                                                             |
| --------------- | ------------------ | ------------ | ------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------- |
| ESLint          | 10.17.0            | 2026-12-11   | npm, already in the repo        | MIT                                          | No: convert its JSON                                                              |
| knip            | 6.57.0             | 2026-12-19   | npm, already in the repo        | ISC                                          | Yes: `--reporter sarif`                                                           |
| Semgrep CE      | 1.190.0            | 2026-12-17   | `pip`, exact version and hashes | LGPL-2.1; its rules have their own licence   | Yes: `--sarif`                                                                    |
| CodeQL          | action v4.39.7     | 2026-12-14   | GitHub action                   | Action MIT; CodeQL itself has GitHub's terms | Yes                                                                               |
| gitleaks        | 8.30.1             | 2026-03-21   | Binary, checksum verified       | MIT                                          | Yes: `--report-format sarif`                                                      |
| OSV-Scanner     | 2.8.1              | 2026-12-22   | Binary, checksum verified       | Apache-2.0                                   | Yes: `--format sarif`                                                             |
| npm audit       | npm 10.9.9         | with Node 22 | Built in                        | n/a                                          | None documented: convert its JSON                                                 |
| Trivy           | 0.77.0             | 2026-12-01   | Binary, checksum verified       | Apache-2.0                                   | Yes: `--format sarif`                                                             |
| SonarQube Cloud | scan action v9.0.0 | 2026-12-16   | GitHub action                   | Action LGPL-3.0; hosted service              | No export found: read `api/issues/search` and `api/hotspots/search`, then convert |
| Dependabot      | n/a                | n/a          | Built into GitHub               | n/a                                          | Not a scanner in our comparison                                                   |

**ESLint:** Microsoft's SARIF formatter depends on ESLint 8 and we use 10, so we write our own converter.

**Binary instead of an action for gitleaks, OSV-Scanner and Trivy:** a checksum fixes the exact file,
and it is one less third-party action running in our CI.

## Fingerprints

Actions (all four commits have a verified signature):

- `github/codeql-action` v4.39.7: `536ab0cf61cdc964bbc218ac93b5274e7c297b2c`
- `SonarSource/sonarqube-scan-action` v9.0.0: `df8fcbf68e4d0aa897a60b23717c13dec6bfe079`
- `actions/upload-artifact` v7.0.2: `cf430e030ddbb5b0abf93d22962f4752f3646cd9`
- `aquasecurity/trivy-action` v0.36.0, only if we ever need it: `ed142fd0673e97e23eac54620cfb913e5ce36c25`

SHA-256 of the Linux x64 files, as published by the GitHub releases API:

- `gitleaks_8.30.1_linux_x64.tar.gz`: `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`
- `osv-scanner_linux_amd64` 2.8.1: `57f5f728d1d2e5fe74c38e9e900d3ce707316b206360cfc3a798eb997d183b1f`
- `trivy_0.77.0_Linux-64bit.tar.gz`: `c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6`
- Semgrep 1.190.0 manylinux x86_64 wheel (PyPI): `6a93bd55b979c9bbb9297bc30d6df287e38ddb77fc4102ea03247075d751cadb`

## Known security problems

| Tool                                 | Problem                                                                           | Fixed in              | Our version                                 |
| ------------------------------------ | --------------------------------------------------------------------------------- | --------------------- | ------------------------------------------- |
| Trivy                                | GHSA-69fq-xp46-6x23, critical: hijacked releases and action tags (March 2026)     | bad: 0.69.4 to 0.69.6 | Safe                                        |
| Trivy                                | GHSA-mcj4-mphf-j9ff, high: path traversal                                         | 0.71.1                | Safe                                        |
| Trivy                                | GHSA-8rc5-4fr6-64pw, medium: plugin file write                                    | 0.72.0                | Safe                                        |
| CodeQL action                        | GHSA-r4rr-x8p7-qv2x, high: tokens exposed to later steps, debug artifacts, cache  | 4.39.7                | Safe, exactly the fixed version             |
| Sonar scan action                    | GHSA-f79p-9c5r-xg88 and GHSA-5xq9-5g24-4g6f, high: command and argument injection | 6.0.0                 | Safe                                        |
| Semgrep, gitleaks, OSV-Scanner, knip | None published on GitHub                                                          | n/a                   | No published advisory does not prove safety |

## Rules we must respect

- **CodeQL** is free only for code under an OSI-approved licence, and may not be offered to others as
  a hosted service. **The sample repo needs an MIT licence too.**
- **Semgrep's own rules** are for internal use and may not be redistributed or offered as a service.
  Never commit them here. Recheck before other people use CodeWarden.
- **Semgrep telemetry** is on when rules come from its registry. Always pass `--metrics=off`.
- **gitleaks** exits with 0 and says "no leaks found" when git itself fails (tested on 8.30.1). Check its
  log for errors and for the number of commits. It gets security patches only. Its author now works on Betterleaks; compare them later.
- **Fork PRs** get no secrets and a read-only `GITHUB_TOKEN`. So on a fork PR the Sonar token is
  missing and uploading SARIF to code scanning can fail. Handle this in steps 5 and 9.
- **GitHub SARIF upload limits:** 10 MB per file, 20 runs per file, 25,000 results per run, and only
  the top 5,000 results are kept.

## SonarQube Cloud (formerly SonarCloud)

- **Plan in use: Free** (seen 2026-12-30). We planned OSS. It is also free, takes public projects under an open-source licence, and works with a
  personal GitHub account. The Free plan only analyses `main` and PRs that target it.
- **Choose it at signup.** On the plan page, scroll down to "Get SonarQube for OSS". Sonar staff said
  in May 2026 that a Free organization cannot be converted directly.
- **Card:** the signup docs ask for a card only for the Team plan. Stop if a card is requested.
- **Two ways to analyse.** Automatic analysis needs no workflow, but has no coverage. Analysis from CI
  supports coverage and needs a token in GitHub Actions secrets. **We use automatic analysis.** Never use both.
- Give Sonar's GitHub app access to **only the selected repositories**.

- **Copied code is not in the issues list.** It is a separate number with its own API.

## Dependabot

Set `cooldown` to 7 days to match our one-week rule (the default is 3). It does not delay security
updates. Done in `.github/dependabot.yml`. TypeScript 6.1 and newer is blocked there, because
typescript-eslint 8.77.0 supports only versions below 6.1.0.

## Sources

[CodeQL terms](https://github.com/github/codeql-cli-binaries/blob/main/LICENSE.md),
[Semgrep rules licence](https://semgrep.dev/legal/rules-license/),
[Semgrep metrics](https://docs.semgrep.dev/metrics),
[Trivy reporting](https://trivy.dev/docs/latest/configuration/reporting/),
[OSV-Scanner output](https://github.com/google/osv-scanner/blob/main/docs/output.md),
[gitleaks](https://github.com/gitleaks/gitleaks),
[knip reporters](https://knip.dev/features/reporters),
[Sonar plans](https://docs.sonarsource.com/sonarqube-cloud/administering-sonarcloud/managing-subscription/subscription-plans),
[Sonar signup](https://docs.sonarsource.com/sonarqube-cloud/administering-sonarcloud/managing-subscription/signing-up-for-plan),
[Sonar OSS signup thread](https://community.sonarsource.com/t/181990),
[fork PR rules](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows),
[SARIF limits](https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/troubleshoot-sarif-uploads/results-exceed-limit),
[Dependabot options](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference).
Advisories come from each repository's GitHub security page and the GitHub Advisory Database.
