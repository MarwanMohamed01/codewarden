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
