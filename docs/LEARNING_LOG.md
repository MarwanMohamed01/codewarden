# Learning Log

## M0: Foundations

### What we built

A strict TypeScript workspace, automatic quality checks, a CI skeleton, a draft threat model,
and a hello-world Worker deployed to Cloudflare (`/health` returns `{"status":"ok"}`).

### What I learned, in plain language

- **Why the architecture looks like this:** a free Worker gets about 10 ms of CPU per request,
  far too little to run scanners like Semgrep. So scanners run in GitHub Actions (free on
  public repos) and the Worker only judges their results.
- **Tools find, agents judge:** scanners are smoke detectors that beep a lot; agents decide
  which beeps are real fires.
- **A Worker** is a small program Cloudflare runs on demand, with no server to manage.
- **Free tiers have hard stops.** Workers AI gives 10,000 neurons a day, then calls fail. I
  checked the limits before building, so the design fits them.
- **Strict checks catch real mistakes.** knip found a dependency we installed but never used.
  A careless `.gitignore` rule hid a file that should have been committed.
- **Secrets stay out of git.** `.dev.vars` is ignored; `.dev.vars.example` is the committed
  template. We tested this instead of assuming it.
- **A threat model comes first.** Writing assets, attackers and trust boundaries before code
  tells us what to defend.
- **Evalite over Promptfoo** because our evals are custom code and Evalite runs on Vitest.

### Still unclear / questions

(Add your own here.)

## M1: Scanner pipeline in CI

### What we built

A sample app with 36 planted problems and 18 safe look-alikes, an answer key, a workflow that runs
eight scanners on it, SonarQube Cloud as the ninth, a package that turns every report into one
format, and a program that measures each tool.

### New words, in plain language

- **SAST:** a tool that reads code without running it, to find security problems.
- **SARIF:** a common file format for scanner results. One reader can then handle many tools.
- **Answer key:** what is really wrong in the sample, written before any tool ran.
- **False alarm (false positive):** a report about code that is fine.
- **Precision:** how many of the reports are real. **Recall:** how many of the real problems were found.
- **Taint tracking:** following a user's input from where it enters to where it is used.
- **Checksum:** the fingerprint of a file. It proves that a download is the file we chose.
- **Pinning:** naming one exact version, so nobody can swap it silently.
- **Artifact:** a file that a workflow run saves.
- **Exit code:** the number a program returns at the end. 0 usually means success.
- **Fork PR:** a change proposed from somebody else's copy of the repo. Its content is hostile until
  proven otherwise.

### What I learned

- **Nine tools together found 25 of 36 problems.** The best one, Sonar, found 14 alone. The numbers are in
  `benchmarks/sample/MEASUREMENT.md`.
- **Scanners do not know the rules of the app.** "Any member can delete any user" looks like normal code.
  All 6 problems of this kind were missed. This is where agents must add value.
- **A missed bug is not a safe bug.** Five security bugs that I expected a tool to find were found by none.
  Semgrep finds a bug written one way and misses it written another way.
- **"Found nothing" and "checked nothing" can look the same.** gitleaks says "no leaks found" when git
  fails. OSV-Scanner writes an empty report without network. Trivy accepts an empty folder. Every job
  must prove that it really scanned.
- **Know where a tool puts its results.** Sonar found the copied function, but showed it as a number and
  not as an issue. Reading only the issues would have looked like a miss.
- **The same line is not the same problem.** ESLint reports the XSS line, but for a style reason. Matching
  by line alone would give it credit it did not earn.
- **One problem can make 25 reports.** CodeQL repeats "missing rate limiting" for every route.
- **The official severity is not the real risk.** The only "critical" package is used by one developer
  script.
- **Scanner output is hostile input.** A file name or message can carry line breaks, hidden characters or
  text that looks like a command.
- **An attack on the real system finds what unit tests miss.** A branch with hostile file names showed two
  weaknesses that all my tests had passed: a file name with a line break could print a fake GitHub error,
  and gitleaks scanned every branch, so one branch could turn `main` red.
- **Tests must include the broken cases.** They caught two mistakes in my own work: a Trivy check that
  refused a good scan, and a text cleaner that left double spaces.

### Still unclear / questions

- Why CodeQL missed 6 problems for which it ran a rule.
- Why Semgrep missed the command injection in `files.ts` but found it in every small test.
- Whether Dependabot updates actions that are pinned by SHA. The first PR will show it.

## M2: GitHub App plumbing

### What we built

A GitHub App that tells our Worker about pull requests, and a scan job that sends its findings to the
Worker. The Worker checks who is speaking, checks the content, and stores everything exactly once.

### New words, in plain language

- **GitHub App:** a robot account with only the rights we choose, on only the repos we choose.
- **Webhook:** a message that GitHub sends to our address when something happens.
- **HMAC signature:** a stamp made from the message and a shared secret. Change one letter and the stamp is
  wrong.
- **OIDC token:** a short-lived ID card for a workflow run, signed by GitHub. We need no secret to check it.
- **Audience:** the name of the service an ID card is made for. We refuse a card made for somebody else.
- **Replay:** sending a real, old message again.
- **Idempotent:** doing it twice has the same result as doing it once.
- **D1:** Cloudflare's small SQL database. **Migration:** a file that creates or changes its tables.
- **CPU time:** the time our code really computes. Waiting for the database does not count.
- **Cold start:** the first request in a fresh Worker. It is slower than the next ones.

### What I learned

- **Check the signature before reading the message,** and over the exact bytes that arrived.
- **Look at what is signed.** GitHub signs the body but not the delivery id, so an attacker could send an old
  message with a new id. That is why we recognise duplicates by the body.
- **A real token is not enough.** A real GitHub token of another workflow must be refused too.
- **Knowing who speaks does not make it true.** The author of a pull request can still send false findings.
- **Measure on the real system.** All tests were green, but real uploads needed up to 30 ms of CPU time and
  the free limit is 10. The main reason was a library that is slow inside a Worker.
- **Measure again after a fix.** I expected the problem to be gone. It was only smaller: 4 to 20 ms.
- **Plan for failure.** An upload may be sent again without harm, so one that is stopped can simply retry.
- **A fast copy of a rule needs a test** that proves it still agrees with the original.

### Still unclear / questions

- What a real pull request from a fork does.
- How far Cloudflare lets a free Worker go over 10 ms. The documentation does not say.

## M3: GitHub MCP server

### What we built

A private server with four tools: read the list of files, read the diff, post a comment, add a label. The agents of
the next milestone will use GitHub only through it and will never hold a key.

### New words, in plain language

- **MCP (Model Context Protocol):** a standard way to offer tools to an AI. The **server** offers them, the **client**
  calls them.
- **Streamable HTTP:** the way MCP messages travel over the internet: one request, one answer.
- **Private key:** the secret that proves "I am this App". It never expires.
- **JWT:** a small signed ID card. Ours is valid for two minutes.
- **Installation token:** what GitHub gives for the ID card. It works for one hour at most, on the repos and with the
  rights we ask for.
- **PKCS#1 and PKCS#8:** two wrappers for the same key. GitHub gives the first, a Worker reads the second.
- **Service binding:** a private line between two Workers, without an address on the internet.
- **Least privilege:** give only the rights that a job really needs.
- **Schema pinning:** saving the fingerprint of a tool and refusing it when it changes.
- **Head commit:** the last commit of a branch. The test merge of GitHub is another commit.
- **Rate limit:** how many requests a service accepts in some time.

### What I learned

- **Measure before building.** The official library was too slow for a fresh Worker. Found on the first day, it
  cost nothing. Found at the end, it would have meant starting again.
- **The first guess about slowness is often wrong.** Writing the answer cost more than reading the diff.
- **GitHub's rights are coarse.** The right to comment is also the right to approve. What GitHub cannot forbid, our
  code must forbid, with a short fixed list instead of a general function.
- **The model must not choose the target.** If the repo and the PR are not arguments, no text can change them.
- **Say what is missing.** "No diff" can mean "binary" or "too large". A silent gap looks like a clean file.
- **Write the note before the action.** If we crash between posting and saving, the note tells us to look first.
- **Test against the real thing.** I thought `&#64;name` was harmless. GitHub's renderer turned it into a real
  mention.
- **Break your own rules to test the tests.** A test that stays green without the rule proves nothing.

### Still unclear / questions

- How GitHub answers when a real limit is reached. We only played it with a fake GitHub.
- What a real pull request from a fork does.
