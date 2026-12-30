# Measurement of milestone 2

Live tests of https://codewarden.marwan-dev.workers.dev on 2026-12-30, with one real pull request in the
sample repo. CPU times come from `wrangler tail`.

## Security and duplicates

| Test                                                             | Expected | Result          |
| ---------------------------------------------------------------- | -------- | --------------- |
| 14 attacks by a stranger (`npm run attack`), 3 rounds            | refused  | 42 of 42        |
| Real GitHub token of another workflow                            | 403      | 403             |
| Real GitHub token made for another service                       | 401      | 401             |
| Real webhook "opened"                                            | 202      | 202, stored     |
| The same webhook, sent again by GitHub                           | 200      | 200, duplicate  |
| Real upload of a pull request (120 findings) and of `main` (127) | 201      | 201, stored     |
| The same file sent again, 5 times                                | 200      | 200, duplicates |
| Other findings for the same run, 6 times                         | 409      | 409             |
| A path outside the repo                                          | 400      | 400             |
| A file above the size limit                                      | 413      | 413             |

After all this, the database had exactly 1 message, 1 pull request and 2 uploads.

## CPU time

A free Worker has 10 ms for each request. The first version was over it:

| Request                        | Requests | CPU time, first version |
| ------------------------------ | -------- | ----------------------- |
| Webhook, first and second      | 2        | 11 and 4 ms             |
| Upload of 120 to 127 findings  | 7        | 8 to 30 ms              |
| Upload of 1,900 findings       | 5        | 29 to 47 ms             |
| Refused tokens, paths and size | 4        | 1 to 15 ms              |

Cloudflare did not stop any of them, but its documentation does not promise that. A stopped upload would
answer with error 1102.

**Reason:** Zod checked every finding, and in a Worker it must use its slow mode, because a Worker may not
create code while it runs. The first request in a fresh Worker is the slowest.

**Fix:** `isFinding`, a small check written by hand. A test proves that it agrees with the Zod schema. The
limit went from 512 KB and 2,000 findings to 256 KB and 1,000.
