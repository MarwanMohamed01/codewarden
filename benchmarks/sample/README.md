# Answer key for codewarden-sample

`answer-key.json` lists what is really wrong in the sample repo, and what only looks wrong. It was
written before any scanner ran, and it belongs to the commit named in the file.

It lives here and not in the sample repo, so that a tool or agent reviewing the sample cannot read
the answers.

## Contents

- **`planted`: 36 real problems.** Each has a place, a category, a severity, a CWE number where one fits
  (CWE is a public list of weakness types), and `expectedTools`: my guess of which tools find it.
- **`decoys`: 18 safe pieces of code that look dangerous.** Reporting one is a false alarm.

An empty `expectedTools` means I expect no scanner to find it. These 6 need someone who understands
what the app should do, so they are the best test for the agents.

Other files:

- **`findings.json`:** all reports in one format, without the messages.
- **`judgements.json`:** which kind of problem each rule is about, and my verdict on reports that are not
  in the key. I wrote it after seeing the results, so it is an opinion you can check and dispute.
- **`MEASUREMENT.md`:** the numbers, made by `npm run measure`.
- **`RESULTS.md`:** notes per tool.

## How to use it (M1 step 8)

- A finding matches when it is about the same problem and touches the same lines. `INFRA-02` can be
  reported on any line of the file, and `KEY-04` exists only in an old commit.
- A finding that is in neither list is checked by hand. It may be a real problem I did not plan, for
  example a missing rate limit. Never count it as a false alarm without looking.
- Never change `expectedTools` after seeing results. The difference between guess and result is
  something we want to learn from.
- `alsoAt` is a second correct place for the same problem. It was added to `SEC-02` and `SAFE-02` after
  the Semgrep run, because both start in one file and end in another. No guess was changed.
- If the sample code changes, update the line numbers and the commit here.

## Limits

- The author of the bugs also wrote the key, and the bugs are small and clear. Real code is harder.
- The vulnerable packages were chosen from the GitHub Advisory Database, which the dependency
  scanners also use. High scores there are expected.
- The sample is one small TypeScript app, so the numbers say nothing about other languages.
