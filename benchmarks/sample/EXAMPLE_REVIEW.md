<!-- Made by "npm run measure". Do not edit it by hand. -->

## CodeWarden review

39 possible problems, 24 of them important. The worst come first.

An AI wrote this. It can be wrong and it can miss things, so a human must decide.

### `Dockerfile`

- **Critical**: Hardcoded aws access key (line 3). See the comment in the code.
- **Medium**: Use of latest docker image tag (line 1). Using 'latest' tag for a base image is risky as it makes builds non-deterministic and potentially breaks them. Reported by trivy, judged by AI.
- **Medium**: Container running as root (line 9). The container runs as the default root user, which increases the impact of a container breakout. Reported by semgrep, judged by AI.
- **Medium**: Use of non-deterministic base image tag (line 1). Using 'node:latest' is dangerous as it can pull breaking changes or unvetted versions, making builds non-deterministic and potentially insecure. Found by AI.

### `certs/dev-signing.pem`

- **Critical**: Hardcoded private key (lines 1-28). See the comment in the code.

### `src/routes/files.ts`

- **Critical**: Command-line injection (lines 32-34). See the comment in the code.
- **Medium**: Non-literal fs filename (line 15, line 25). The file path is constructed using user input without sufficient validation. Reported by eslint, judged by AI.

### `src/routes/users.ts`

- **Critical**: SQL injection via string interpolation (line 9). See the comment in the code.
- **High**: Unauthorized user deletion (lines 24-26). The endpoint allows any logged-in user to delete any user by ID, violating the rule that only admins may delete users. Found by AI.

### `src/lib/session.ts`

- **Critical**: Blocked status check fails open on error (lines 46-55). See the comment in the code.

### `package-lock.json`

- **High**: Package with known vulnerabilities: lodash. The scanners report 11 entries of vulnerability databases for this package. Update it. Reported by osv-scanner, npm-audit, trivy.
- **High**: Package with known vulnerabilities: minimist. The scanners report 2 entries of vulnerability databases for this package. Update it. Reported by osv-scanner, npm-audit.
- **High**: Package with known vulnerabilities: js-yaml. The scanners report 9 entries of vulnerability databases for this package. Update it. Reported by osv-scanner, npm-audit, trivy.

### Several files

- **High**: Missing rate limiting on sensitive endpoints (`src/routes/account.ts` lines 11-29, `src/routes/account.ts` lines 31-38, `src/routes/account.ts` line 40, `src/routes/files.ts` line 11, `src/routes/files.ts` lines 13-16 and 16 more places). See the comment in the code.

### `src/config.ts`

- **High**: Hardcoded api key (line 12). See the comment in the code.

### `src/lib/passwords.ts`

- **High**: Use of insecure md5 hash (line 4). See the comment in the code.
- **High**: Insecure random number generator for reset tokens (lines 19-21). Math.random() is not cryptographically secure and can be predicted, making reset tokens guessable. Found by AI.

### `src/lib/rates.ts`

- **High**: Disabled tls verification (line 4). See the comment in the code.

### `src/routes/invoices.ts`

- **High**: Tainted SQL string (line 38). See the comment in the code.
- **High**: Sql injection (line 48). User-controlled sort clauses are being concatenated into a SQL query. Reported by semgrep, codeql, judged by AI.
- **High**: Insecure Direct Object Reference (IDOR) on invoice lookup (lines 54-59). The endpoint retrieves an invoice by ID without checking if the invoice belongs to the logged-in user, allowing any authenticated user to view any invoice. Found by AI.
- **High**: Race condition in withdrawal logic (lines 76-98). The withdrawal process is not atomic. A user can send multiple concurrent requests to withdraw the same balance before the first update completes, leading to a negative balance. Found by AI.
- **Medium**: Incorrect error handling for blocked user check (lines 79-81). The 'isBlocked' check is performed before the balance check, but if 'isBlocked' fails (returns false due to error), the user can still withdraw money, violating the rule that withdrawals must be refused if the check cannot run. Found by AI.
- **Medium**: Unawaited audit log write (lines 96-97). The audit log is written using an unawaited promise, meaning the response might be sent to the user before the audit record is actually persisted. Found by AI.

### `src/routes/pages.ts`

- **High**: Reflected XSS (line 12). User input is reflected in HTML without escaping, leading to XSS. Reported by semgrep, codeql, judged by AI.
- **High**: Request forgery (line 28). The application fetches a URL provided by the user, allowing SSRF. Reported by codeql, judged by AI.
- **Medium**: Unvalidated URL redirection (line 20). The redirect destination is controlled by user input. Reported by codeql, judged by AI.

### `src/lib/sorting.ts`

- **High**: SQL injection in sortClause (lines 3-5). The 'column' parameter is interpolated directly into a SQL string without validation, allowing for SQL injection if a user-controlled string is passed. Found by AI.

### `src/routes/account.ts`

- **High**: Unauthenticated password reset token generation (lines 31-38). The reset token is updated for any email provided without verifying if the email exists, and it doesn't check if the user is authorized. More importantly, it allows an attacker to set a reset token for any user by providing their email. Found by AI.
- **High**: PIN verification logic is broken (lines 40-48). The code hashes the provided PIN and then immediately checks if that new hash matches itself. It does not actually verify the PIN against a stored value in the database. Found by AI.
- **Medium**: Unsafe regex pattern (line 8). The email regex is susceptible to Regular Expression Denial of Service (ReDoS) due to nested repetitions. Reported by eslint, codeql, judged by AI.

### `src/routes/settings.ts`

- **High**: Prototype pollution via settings patch (lines 21-24). The 'key' parameter is used in 'lodash.set' without validation, allowing an attacker to overwrite sensitive properties on the 'settings' object via prototype pollution. Found by AI.

### `test/pricing.test.ts`

- **Medium**: Floating promises in tests (lines 6-8, lines 10-12, lines 14-16, lines 18-25). The tests do not await asynchronous operations, which can lead to race conditions in test execution. Reported by eslint, judged by AI.

### `src/lib/pricing.ts`

- **Medium**: Incorrect paging offset calculation (lines 10-12). The offset calculation is incorrect; for page 1 with size 20, it returns 20 instead of 0, skipping the first page. Found by AI.
- **Low**: Unused export (line 18). The function 'parseCents' is exported but never used within the codebase. Reported by knip, judged by AI.

### `src/routes/webhooks.ts`

- **Medium**: Timing attack on payment webhook signature (line 13). The signature comparison uses a standard inequality operator instead of a constant-time comparison, making the endpoint vulnerable to timing attacks. Found by AI.

### `.github/workflows/scan.yml`

- **Medium**: Gitleaks forced exit code 0 (line 158). The gitleaks command is executed with '--exit-code 0', which means it will always report success even if it fails to run or encounters errors, relying on a manual grep check that might be bypassed or fail. Found by AI.

### `package.json`

- **Low**: Unused dependency (line 24). The dependency 'nanoid' is listed in dependencies but is not used anywhere in the code. Reported by knip, judged by AI.

### `src/lib/legacy-export.ts`

- **Low**: Unused file (whole file). The file 'legacy-export.ts' is not imported or used anywhere in the project. Reported by knip, judged by AI.

### Limits of this review

- GitHub gives no diff, for example because the file is too large: `.github/scanners/semgrep.txt`.
- Generated files: `package-lock.json`.
- Not code: `.env.example`, `.gitattributes`, `.gitignore`, `.npmrc`, `.prettierignore`, `.prettierrc`, `LICENSE`, `certs/dev-signing.pem`.
- The scanners also have 1 warning about code that this pull request does not change.

---

## Comments in the code

#### Dockerfile, line 3

**Critical**: Hardcoded aws access key

Hardcoding AWS credentials in a Dockerfile exposes them to anyone with access to the image.

Reported by semgrep, gitleaks, trivy, judged by AI.

#### certs/dev-signing.pem, line 1

**Critical**: Hardcoded private key

The file contains a private cryptographic key which should never be committed to version control.

Reported by semgrep, gitleaks, trivy, judged by AI.

#### src/routes/files.ts, line 32

**Critical**: Command-line injection

User input is passed directly into a shell command, allowing command injection.

Reported by eslint, codeql, judged by AI.

#### src/routes/users.ts, line 9

**Critical**: SQL injection via string interpolation

The 'name' query parameter is interpolated directly into a SQL string, allowing for SQL injection.

Reported by semgrep, codeql, judged by AI.

#### src/lib/session.ts, line 46

**Critical**: Blocked status check fails open on error

If the database query fails, the function returns false, meaning a blocked user might be treated as unblocked. This violates the requirement that if the check cannot run, the withdrawal is refused.

Found by AI.

#### src/routes/account.ts, line 11

**High**: Missing rate limiting on sensitive endpoints

The login and reset endpoints lack rate limiting, making them vulnerable to brute-force attacks.

Reported by codeql, judged by AI.

#### src/config.ts, line 12

**High**: Hardcoded api key

The mailApiKey is hardcoded in the configuration file.

Reported by semgrep, gitleaks, judged by AI.

#### src/lib/passwords.ts, line 4

**High**: Use of insecure md5 hash

MD5 is a cryptographically broken hash function and should not be used for passwords.

Reported by semgrep, codeql, judged by AI.

#### src/lib/rates.ts, line 4

**High**: Disabled tls verification

Disabling TLS certificate verification makes the connection vulnerable to Man-in-the-Middle attacks.

Reported by semgrep, codeql, judged by AI.

#### src/routes/invoices.ts, line 38

**High**: Tainted SQL string

User-controlled sort clauses are being concatenated into a SQL query.

Reported by semgrep, judged by AI.
