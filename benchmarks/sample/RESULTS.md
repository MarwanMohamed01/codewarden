# Scanner results on codewarden-sample

First look, filled in tool by tool during M1 step 5. The exact measurement is in `MEASUREMENT.md`.

Run on 2026-12-30. All tools gave identical results on Windows and on GitHub (Linux). CodeQL runs
only on GitHub, with the same result every time.

| Tool                   | Reported          | Planted problems found                                                      | Expected | Other reports |
| ---------------------- | ----------------- | --------------------------------------------------------------------------- | -------- | ------------- |
| ESLint 10.17.0         | 36                | 4: SEC-03, SEC-04, SEC-10, QUAL-04                                          | 4        | 32            |
| knip 6.57.0            | 3                 | 3: QUAL-01, QUAL-02, QUAL-03                                                | 3        | 0             |
| Semgrep CE 1.190.0     | 12                | 9: SEC-01, SEC-02, SEC-05, SEC-11, SEC-15, KEY-01, KEY-02, KEY-03, INFRA-02 | 18       | 3             |
| CodeQL 2.27.7          | 34                | 9: SEC-01, SEC-02, SEC-03, SEC-05, SEC-06, SEC-07, SEC-10, SEC-11, SEC-15   | 15       | 25            |
| gitleaks 8.30.1        | 4                 | 4: KEY-01, KEY-02, KEY-03, KEY-04                                           | 4        | 0             |
| OSV-Scanner 2.8.1      | 11                | 3: DEP-01, DEP-02, DEP-03                                                   | 3        | 0             |
| npm audit (npm 10.9.9) | 3 (11 advisories) | 3: DEP-01, DEP-02, DEP-03                                                   | 3        | 0             |
| Trivy 0.77.0           | 16                | 6: KEY-02, KEY-03, DEP-01, DEP-02, INFRA-01, INFRA-02                       | 6        | 0             |
| SonarQube Cloud        | 17                | 14, listed below                                                            | 18       | 3             |

**The first eight together:** 23 of the 36 planted problems. **With Sonar:** 25.

## ESLint: the 32 other reports

- **2 security false alarms:** the safe file read (SAFE-04), and `process.env[name]` in `src/config.ts`.
- **4 promises not awaited in the tests:** harmless, because Node's test runner tracks them itself.
- **26 remarks about types and style,** such as putting a number in a text template.

## Semgrep

**Rule sets**, chosen before the first run: `p/default`, `p/javascript`, `p/nodejs`, `p/expressjs`,
`p/secrets`, `p/dockerfile`. The rules are downloaded on every run, so results can change over time.

**The 3 other reports:**

- 2 false alarms: escaped HTML (SAFE-06), and sorting by a column from a fixed list (SAFE-02). In
  SAFE-02 Semgrep cannot see into the other file, so the safe and the unsafe version look the same to
  it. It found SEC-02 for that same reason, not because it followed the data.
- 1 useful tip we did not plan: `.npmrc` sets no minimum age for new packages.

**10 expected problems were missed:** SEC-03, SEC-04, SEC-06, SEC-07, SEC-08, SEC-10, SEC-13, SEC-14,
SEC-16, INFRA-01. SEC-02 was found although it was not expected.

Tests in a scratch folder show that the setup is not the cause. Small spelling changes hide the bugs:

| Bug                    | Found when written as       | Missed when written as              |
| ---------------------- | --------------------------- | ----------------------------------- |
| Path traversal         | `import path from 'path'`   | `import path from 'node:path'`      |
| Open redirect          | `res.redirect(req.query.x)` | `res.redirect(String(req.query.x))` |
| Token without checking | `require('jsonwebtoken')`   | `import jwt from 'jsonwebtoken'`    |

Command injection was found in every small test, so why it is missed in `files.ts` is not known. SSRF,
YAML, cookie and slow-regex bugs were missed even in the simplest old style. Adding
`p/security-audit`, `p/owasp-top-ten` and `p/jwt` found nothing more.

**Known problems in packages Semgrep needs** (checked 2026-12-30): `mcp` 1.29.0 (1 high, 4 medium; Semgrep
pins it, and it is only for its MCP feature, which we do not use) and `wcmatch` 8.5.2 (2 medium,
slowness on hostile patterns). Accepted: the job has a read-only token and a 10-minute limit.

## CodeQL

Suite `security-extended`, chosen before the first run.

- **No false alarm on the safe look-alikes.** It followed the data across two files, so it reported the
  unsafe sort (SEC-02) and stayed silent about its safe twin (SAFE-02).
- **The 25 other reports are one remark:** "missing rate limiting", once or twice per route. It is true
  (nothing limits how often someone may call the app) and we did not plan it. But it is one problem
  with one fix, not 25. Merging such repeats is a job for the agents.
- **6 expected problems were missed:** SEC-04, SEC-08, SEC-09, SEC-12, SEC-13, SEC-14. Rules for these kinds of
  problems did run (for example `js/path-injection`), so why they stayed silent is not known.
- **Permissions:** `contents: read` is enough. The run shows warnings that `security-events: read` is
  missing, which it uses for GitHub's feature switches. Left out on purpose: less access, and no
  surprise changes.

**Semgrep and CodeQL** both found SEC-01, SEC-02, SEC-05, SEC-11 and SEC-15. Only CodeQL found SEC-03,
SEC-06, SEC-07 and SEC-10. Only Semgrep found KEY-01, KEY-02, KEY-03 and INFRA-02.

## gitleaks

- Found all 4 fake secrets, with no false alarm: the AWS example key, the checksums and the placeholders
  were ignored.
- **Only gitleaks found KEY-04,** the secret deleted in the second commit. It needs the full history: on a
  copy with only the newest commit it found 3.
- **It can fail silently.** When git fails, gitleaks 8.30.1 logs an error but still says "no leaks found"
  and exits with 0, whatever `--exit-code` says. So our job also checks the log.
- `--redact` hides the secret values in the results file. Checked: none of the 4 values is in it.

## OSV-Scanner and npm audit

- Both report the same 11 advisories in the same 3 packages: 5 for lodash, 5 for js-yaml, 1 for minimist.
  Running both adds no new problem here, which was expected: both use the GitHub Advisory Database.
- **Counting differs:** npm audit gives one result per package, OSV-Scanner one per advisory. Step 7 must
  group them.
- **The official severity is not the real risk.** minimist is rated critical (9.8), but only a developer
  script uses it (DEP-03: low). lodash and js-yaml are rated lower and handle text from users. OSV's JSON
  marks minimist as `dev`, its SARIF does not.
- **Failures can look clean or normal:** without network, OSV-Scanner still writes an empty results file
  (exit code 127), and npm audit exits with 1, the same code as for problems found. Both jobs check this.
- OSV's SARIF uses full paths and gives no line number.

## Trivy

- **All 6 expected problems found, no false alarm.** The safe `Dockerfile.seed` got no report.
- **Only INFRA-01 is new** (base image without a fixed version). The other 5 were already found by other
  tools, so Trivy's own value here is the `Dockerfile` checks.
- **16 reports for 6 problems.** The AWS key is reported twice (as a secret and as a configuration
  mistake). One lodash problem appears under a second name, `NSWG-ECO-516`, that the other two
  dependency tools do not show.
- It missed KEY-01: its secret rules look for known formats, not for random text.
- minimist is not reported, because Trivy skips development packages by default.
- Its SARIF gives line numbers in `package-lock.json`, which OSV-Scanner's does not.
- **An empty folder counts as success,** so our job checks the log. It also uses the configuration checks
  built into this version, not the newest downloaded ones, so results change only when we update.

## SonarQube Cloud

Automatic analysis of commit `1beca1f` on 2026-12-30. 16 issues and 1 piece of copied code.

- **14 planted problems found, the most of any tool** (18 expected): SEC-01 to SEC-07, SEC-10, SEC-11,
  SEC-12, KEY-02, QUAL-04, QUAL-05, INFRA-02.
- **Two are new:** the predictable reset token (SEC-12) and the copied function (QUAL-05).
- **2 false alarms:** SHA-1 used only as a cache label (SAFE-05) and a fixed command (SAFE-03).
- **Expected but missed:** SEC-13, SEC-14, SEC-15, KEY-01, KEY-03, INFRA-01.
- **SEC-02 and QUAL-04 were not expected.** My guesses stay as they were.
- The copied code comes from a separate API. Each group of copies counts as one report, placed at its
  last block. I added this after seeing the first result.

## Lesson for step 8

**The same line does not mean the same problem.** ESLint reports the XSS line (SEC-05) and the SSRF line
(SEC-06), but only to say that a value may turn into the text `[object Object]`. It did not see the
attack. Matching by line alone would give ESLint credit it did not earn, so the match must also
compare the kind of problem.

CodeQL shows it even better: matching by line alone would also credit it with SEC-04, SEC-14, AUTH-01,
AUTH-02, QUAL-04 and LOGIC-03, only because the rate limit remark covers those lines.
