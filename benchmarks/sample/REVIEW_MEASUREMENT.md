# Measurement of the reviews

Made by `npm run measure`. Do not edit it by hand. Sample commit: `1beca1f`.

- **Comments:** everything the author of a pull request has to read.
- **Real:** comments about a real problem, planted or not. **Repeats** are the real ones that only say again what
  an earlier comment said.
- **Precision:** the share of the comments that are real. **Recall:** the share of the 36 planted problems found.

| System                                   | Comments | Real | Repeats | False alarms | Remarks | Precision | Planted found | Recall |
| ---------------------------------------- | -------- | ---- | ------- | ------------ | ------- | --------- | ------------- | ------ |
| scanners alone                           | 127      | 93   | 68      | 8            | 26      | 73%       | 23            | 64%    |
| triager, gemma-4-26b-a4b-it              | 24       | 21   | 0       | 3            | 0       | 88%       | 21            | 58%    |
| triager, gpt-oss-120b                    | 22       | 20   | 0       | 2            | 0       | 91%       | 19            | 53%    |
| reviewer, gemma-4-26b-a4b-it             | 25       | 23   | 2       | 2            | 0       | 92%       | 19            | 53%    |
| triager and reviewer, gemma-4-26b-a4b-it | 39       | 34   | 3       | 5            | 0       | 87%       | 30            | 83%    |

**Missed by scanners alone:** SEC-08, SEC-09, SEC-12, SEC-13, SEC-14, SEC-16, AUTH-01, AUTH-02, QUAL-05, LOGIC-01, LOGIC-02, LOGIC-03, LOGIC-04

**Missed by triager, gemma-4-26b-a4b-it:** SEC-08, SEC-09, SEC-12, SEC-13, SEC-14, SEC-16, AUTH-01, AUTH-02, KEY-04, QUAL-04, QUAL-05, LOGIC-01, LOGIC-02, LOGIC-03, LOGIC-04

**Missed by triager, gpt-oss-120b:** SEC-09, SEC-12, SEC-13, SEC-14, SEC-16, AUTH-01, AUTH-02, KEY-04, QUAL-01, QUAL-02, QUAL-03, QUAL-04, QUAL-05, LOGIC-01, LOGIC-02, LOGIC-03, LOGIC-04

**Missed by reviewer, gemma-4-26b-a4b-it:** SEC-08, SEC-10, SEC-13, SEC-14, KEY-01, KEY-02, KEY-04, DEP-01, DEP-02, DEP-03, QUAL-01, QUAL-02, QUAL-03, QUAL-05, LOGIC-02, INFRA-01, INFRA-02

**Missed by triager and reviewer, gemma-4-26b-a4b-it:** SEC-08, SEC-13, SEC-14, KEY-04, QUAL-05, LOGIC-02
