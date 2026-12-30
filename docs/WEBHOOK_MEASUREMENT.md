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

The PR was then updated and its scan was run a second time ("rerun"). Everything gave the same results, and the
second attempt was stored apart from the first. In the end the database had exactly 2 messages, 1 pull
request and 4 uploads.

## CPU time

A free Worker has 10 ms for each request. The first version was over it, so uploads got a faster check:

| Request                                     | First version               | Faster version             |
| ------------------------------------------- | --------------------------- | -------------------------- |
| New webhook                                 | 11 ms (1 request)           | 5 ms (1 request)           |
| Normal upload (120 to 127 findings), middle | 13 ms (7 requests)          | 8.5 ms (12 requests)       |
| Normal upload, lowest to highest            | 8 to 30 ms                  | 4 to 20 ms                 |
| Normal upload, over 10 ms                   | 4 of 7                      | 6 of 12                    |
| Largest upload, lowest to highest           | 29 to 47 ms, 1,900 findings | 7 to 24 ms, 1,000 findings |
| Largest upload, over 10 ms                  | 5 of 5                      | 8 of 10                    |

**This is better, but not solved.** Half of the normal uploads are still over 10 ms. The same file needed 4 ms
once and 20 ms another time, so a part of it is not in our hands. The largest uploads are also smaller than
before, so those two columns cannot be compared directly.

Cloudflare did not stop any request, not even the one with 47 ms. Its documentation does not promise that.

**If Cloudflare stops an upload:** it answers with error 1102 and HTTP code 503. The upload step then tries
again up to 3 times, which is safe because the same file is stored once. If all tries fail, the job is red, so
nothing is lost silently. This was read in the documentation, not seen. A stopped webhook is **not** sent
again by GitHub on its own.

**Reason for the slow first version:** Zod checked every finding, and in a Worker it must use its slow mode,
because a Worker may not create code while it runs. `isFinding` does the same by hand, and a test proves that
both agree. The limit went from 512 KB and 2,000 findings to 256 KB and 1,000.
