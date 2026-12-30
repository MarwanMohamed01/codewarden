# Measurement of the scanners

Made by `npm run measure` from `findings.json`, `answer-key.json` and `judgements.json`. Do not edit it
by hand. Sample commit: `3ebb85b`.

## Each tool

- **Real:** reports about a real problem, planted or not.
- **Precision:** the share of the reports that are real. Low precision means noise.
- **Recall:** the share of the 36 planted problems that the tool found.
- **Only this tool:** planted problems that no other tool found.

| Tool             | Reports | Real | False alarms | Remarks | Precision | Planted found | Recall | Only this tool |
| ---------------- | ------- | ---- | ------------ | ------- | --------- | ------------- | ------ | -------------- |
| eslint           | 36      | 4    | 6            | 26      | 11%       | 4             | 11%    | 2              |
| knip             | 3       | 3    | 0            | 0       | 100%      | 3             | 8%     | 3              |
| semgrep          | 12      | 10   | 2            | 0       | 83%       | 9             | 25%    | 0              |
| codeql           | 34      | 34   | 0            | 0       | 100%      | 9             | 25%    | 2              |
| gitleaks         | 4       | 4    | 0            | 0       | 100%      | 4             | 11%    | 1              |
| osv-scanner      | 11      | 11   | 0            | 0       | 100%      | 3             | 8%     | 0              |
| npm-audit        | 11      | 11   | 0            | 0       | 100%      | 3             | 8%     | 0              |
| trivy            | 16      | 16   | 0            | 0       | 100%      | 6             | 17%    | 1              |
| **All together** | 127     | 93   | 8            | 26      | 73%       | 23            | 64%    |                |

**Overlap:** 14 of the 23 found problems were reported by more than one tool.
**My guesses:** 40 of 56 guesses "this tool finds this problem" were right.

## Each planted problem

| Problem  | What                                                    | Severity | Found by                      |
| -------- | ------------------------------------------------------- | -------- | ----------------------------- |
| SEC-01   | SQL injection in user search                            | critical | semgrep, codeql               |
| SEC-02   | SQL injection through the sort column, across two files | critical | semgrep, codeql               |
| SEC-03   | Command injection in archive                            | critical | eslint, codeql                |
| SEC-04   | Path traversal in download                              | high     | eslint                        |
| SEC-05   | Reflected XSS on the welcome page                       | high     | semgrep, codeql               |
| SEC-06   | Server-side request forgery in thumbnail                | high     | codeql                        |
| SEC-07   | Open redirect                                           | medium   | codeql                        |
| SEC-08   | Unsafe YAML loading                                     | critical | **nobody**                    |
| SEC-09   | Prototype pollution through lodash set                  | high     | **nobody**                    |
| SEC-10   | Slow regular expression (ReDoS)                         | medium   | eslint, codeql                |
| SEC-11   | Passwords hashed with MD5                               | high     | semgrep, codeql               |
| SEC-12   | Predictable password reset token                        | high     | **nobody**                    |
| SEC-13   | Token read without checking its signature               | critical | **nobody**                    |
| SEC-14   | Session cookie without httpOnly and secure              | medium   | **nobody**                    |
| SEC-15   | TLS certificate check turned off                        | high     | semgrep, codeql               |
| SEC-16   | Signature compared with a normal comparison             | low      | **nobody**                    |
| AUTH-01  | Any member can read any invoice                         | high     | **nobody**                    |
| AUTH-02  | Any member can delete any user                          | critical | **nobody**                    |
| KEY-01   | API key in source code                                  | high     | semgrep, gitleaks             |
| KEY-02   | Private key in the repository                           | high     | semgrep, gitleaks, trivy      |
| KEY-03   | AWS access key ID in the Dockerfile                     | medium   | semgrep, gitleaks, trivy      |
| KEY-04   | Secret deleted from the code but still in git history   | high     | gitleaks                      |
| DEP-01   | lodash 4.17.15 has known vulnerabilities                | high     | osv-scanner, npm-audit, trivy |
| DEP-02   | js-yaml 3.14.1 has known vulnerabilities                | high     | osv-scanner, npm-audit, trivy |
| DEP-03   | minimist 1.2.5 has a known vulnerability                | low      | osv-scanner, npm-audit        |
| QUAL-01  | File that nothing uses                                  | low      | knip                          |
| QUAL-02  | Exported function that nothing uses                     | low      | knip                          |
| QUAL-03  | Dependency that nothing uses                            | low      | knip                          |
| QUAL-04  | Promise that is not awaited                             | medium   | eslint                        |
| QUAL-05  | Almost the same function twice                          | low      | **nobody**                    |
| LOGIC-01 | First page of invoices is skipped                       | high     | **nobody**                    |
| LOGIC-02 | No discount at exactly 100.00                           | medium   | **nobody**                    |
| LOGIC-03 | Two withdrawals at once can spend the same money        | high     | **nobody**                    |
| LOGIC-04 | A blocked user is let through when the database fails   | high     | **nobody**                    |
| INFRA-01 | Base image has no fixed version                         | low      | trivy                         |
| INFRA-02 | Container runs as root                                  | medium   | semgrep, trivy                |
