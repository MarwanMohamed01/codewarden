# Measurement of milestone 3

Live tests of the private Worker `codewarden-mcp` on 2027-01-01, with a real pull request in the sample repo: 115
files, hostile file names, hidden characters, text that tries to command an AI, a picture and a file of 15,000
lines. CPU times come from `wrangler tail`. A free Worker has 10 ms for each request.

## Why we do not use the official MCP library

Measured with a throwaway Worker and a throwaway key before anything was built:

| First request in a fresh Worker           | CPU time          |
| ----------------------------------------- | ----------------- |
| Sign the ID card for GitHub               | 1 ms              |
| List the tools with the official library  | 8, 8 and 9 ms     |
| Call a tool with the official library     | 12 and 15 ms      |
| **Our own server, whole first real call** | **6 ms and 7 ms** |

Once the Worker is warm, the library needs only 0 to 2 ms. But pull requests are rare, so most calls meet a fresh
Worker. Our server is 34 KB, the test Worker with the library was 353 KB. A test lets the official client talk to
our server.

## CPU time of the tools

| Tool                  | First version         | Now                  |
| --------------------- | --------------------- | -------------------- |
| `list_files`          | 9 to 15 ms (4 calls)  | 3 to 7 ms (6 calls)  |
| `get_diff`            | 9 to 18 ms (11 calls) | 3 to 5 ms (16 calls) |
| `post_review_comment` | not measured          | 1 to 6 ms (10 calls) |
| `add_label`           | not measured          | 2 and 3 ms           |
| Checking the tools    | 0 ms                  | 0 to 1 ms            |

No measured call of the current version was above 10 ms. What helped: smaller answers (64 KB for the whole diff,
128 KB for one file, before 256 KB), reading the answer of GitHub in one go, and a quick look before searching for
hidden characters. Most of the time had gone into writing the answer, not into reading the diff.

These are few calls on one day. Cloudflare reports whole milliseconds and leaves out log lines when requests come
too fast, so the first two tries of the measurement were incomplete and were thrown away.

## Security and duplicates

| Test                                                                        | Result                               |
| --------------------------------------------------------------------------- | ------------------------------------ |
| 24 attacks through the private entrances (`npm run attack-mcp`), writing on | 24 of 24 refused                     |
| Address of the Worker from the internet                                     | 404, it has none                     |
| 14 old attacks on the public Worker (`npm run attack`)                      | 14 of 14 refused                     |
| The same comment 5 times at the same time                                   | 1 comment, 4 told to wait            |
| The same comment again, and another text for the same line                  | "duplicate", still 1 comment         |
| Lost answer: our note set back to "pending"                                 | Found its comment on GitHub, still 1 |
| The same label twice                                                        | "added", then "duplicate"            |
| `@name` and a picture in a comment                                          | Shown as plain text                  |
| Hidden characters and hostile file names                                    | Made visible and marked              |
| Binary file and 15,000 lines                                                | Listed as missing, `complete: false` |
| Writing switched off                                                        | Refused before a token is made       |

Ten safety rules were also broken on purpose, one test run for eight and one for two. Each one turned at least one
test red.

**Only tested against a fake GitHub:** the limits of 10 and 30 comments, the rate limits of GitHub, and pull requests
from forks.
