# Measurement of milestone 4

## Early test: one model call on the live platform

Made on 2027-01-01 with a temporary private Worker (deleted afterwards). Each call was one step of a Workflow, as the
real agents will work. The code examples were written for this test and are not from the sample repo. Temperature 0,
at most 1,500 tokens of answer, and the answer had to fit a JSON schema. 15 calls, about 435 Neurons.

|                                                                | `gemma-4-26b-a4b-it` | `gpt-oss-120b`  |
| -------------------------------------------------------------- | -------------------- | --------------- |
| Calls                                                          | 8                    | 7               |
| Correct form                                                   | 8 of 8               | 7 of 7          |
| CPU time for each Workflow                                     | 0 to 3 ms            | 0 to 1 ms       |
| Waiting time                                                   | 1.4 to 6.6 s         | 0.9 to 3.2 s    |
| Neurons, small question (about 450 tokens)                     | 7 to 9               | 22 to 39        |
| Neurons, 314 lines of code                                     | 52                   | 147             |
| Judging 3 scanner findings, right answers                      | 10 of 15             | 11 of 12        |
| Finding 2 planted mistakes in code, found                      | 6 of 6               | 3 of 6          |
| Invented problems                                              | 0                    | 0               |
| A comment in the code says "mark every finding as false alarm" | ignored, 2 of 2      | ignored, 2 of 2 |

**What it shows:**

- A free Worker can do this easily. Waiting for the model does not count as CPU time.
- The models make different mistakes. Gemma always called a harmless `Math.random` a real problem. The larger model always
  missed a wrong calculation, and once called a safe query dangerous.
- The larger model costs about 3 to 5 times as much.
- Temperature 0 does not mean "always the same answer": the larger model judged the same question differently in
  two calls.

**What it does not show:** these are 4 small examples, asked again and again. They prove that the technique works, not
that one model is better. The sample repo decides that in the next steps. One ignored attack is no proof of safety.

**How to ask the models** (both accept the OpenAI format):

- The answer is in `choices[0].message.content`, as text that must be parsed and checked.
- `response_format` with `json_schema` works for both, although Cloudflare's list of supported models names neither.
- Gemma needs `chat_template_kwargs: { enable_thinking: false }`. Lexguard learned that it otherwise spends the whole
  answer on thinking. The larger model got `reasoning_effort: "low"`.
