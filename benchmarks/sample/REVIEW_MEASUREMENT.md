# Measurement of the reviews

Made by `npm run measure`. Do not edit it by hand. Sample commit: `1beca1f`.

- **Comments:** everything the author of a pull request has to read.
- **Real:** comments about a real problem, planted or not. **Repeats** are the real ones that only say again what
  an earlier comment said.
- **Precision:** the share of the comments that are real. **Recall:** the share of the 36 planted problems found.

| System         | Comments | Real | Repeats | False alarms | Remarks | Precision | Planted found | Recall |
| -------------- | -------- | ---- | ------- | ------------ | ------- | --------- | ------------- | ------ |
| scanners alone | 127      | 93   | 68      | 8            | 26      | 73%       | 23            | 64%    |

**Missed by scanners alone:** SEC-08, SEC-09, SEC-12, SEC-13, SEC-14, SEC-16, AUTH-01, AUTH-02, QUAL-05, LOGIC-01, LOGIC-02, LOGIC-03, LOGIC-04
