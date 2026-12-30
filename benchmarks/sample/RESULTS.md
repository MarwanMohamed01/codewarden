# Scanner results on codewarden-sample

First look, filled in tool by tool during M1 step 5. The exact measurement comes in step 8.

Run on 2026-12-30. ESLint and knip gave identical results on Windows and on GitHub (Linux). Semgrep ran
on Windows only so far.

| Tool               | Reported | Planted problems found                                                      | Expected | Other reports |
| ------------------ | -------- | --------------------------------------------------------------------------- | -------- | ------------- |
| ESLint 10.17.0     | 36       | 4: SEC-03, SEC-04, SEC-10, QUAL-04                                          | 4        | 32            |
| knip 6.57.0        | 3        | 3: QUAL-01, QUAL-02, QUAL-03                                                | 3        | 0             |
| Semgrep CE 1.190.0 | 12       | 9: SEC-01, SEC-02, SEC-05, SEC-11, SEC-15, KEY-01, KEY-02, KEY-03, INFRA-02 | 18       | 3             |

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

## Lesson for step 8

**The same line does not mean the same problem.** ESLint reports the XSS line (SEC-05) and the SSRF line
(SEC-06), but only to say that a value may turn into the text `[object Object]`. It did not see the
attack. Matching by line alone would give ESLint credit it did not earn, so the match must also
compare the kind of problem.
