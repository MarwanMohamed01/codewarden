# Scanner results on codewarden-sample

First look, filled in tool by tool during M1 step 5. The exact measurement comes in step 8.

Run on 2026-12-30 against sample commit `2eeab04`, on Windows and on
GitHub (Linux), with identical results.

| Tool           | Reported | Planted problems found             | Expected | Other reports |
| -------------- | -------- | ---------------------------------- | -------- | ------------- |
| ESLint 10.17.0 | 36       | 4: SEC-03, SEC-04, SEC-10, QUAL-04 | 4        | 32            |
| knip 6.57.0    | 3        | 3: QUAL-01, QUAL-02, QUAL-03       | 3        | 0             |

## ESLint: the 32 other reports

- **2 security false alarms:** the safe file read (SAFE-04), and `process.env[name]` in `src/config.ts`.
- **4 promises not awaited in the tests:** harmless, because Node's test runner tracks them itself.
- **26 remarks about types and style,** such as putting a number in a text template.

## Lesson for step 8

**The same line does not mean the same problem.** ESLint reports the XSS line (SEC-05) and the SSRF line
(SEC-06), but only to say that a value may turn into the text `[object Object]`. It did not see the
attack. Matching by line alone would give ESLint credit it did not earn, so the match must also
compare the kind of problem.
