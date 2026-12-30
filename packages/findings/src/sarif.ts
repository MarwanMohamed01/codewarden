import { z } from 'zod';
import { type Finding, findingSchema, type Tool } from './finding.ts';
import { cleanText, repoPath } from './text.ts';

const MAX_RUNS = 20;
const MAX_RESULTS = 25_000;

const componentSchema = z.object({
  rules: z
    .array(
      z.object({
        id: z.string(),
        defaultConfiguration: z.object({ level: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

const sarifSchema = z.object({
  version: z.literal('2.1.0'),
  runs: z
    .array(
      z.object({
        tool: z.object({
          driver: componentSchema,
          extensions: z.array(componentSchema).optional(),
        }),
        invocations: z.array(z.object({ executionSuccessful: z.boolean() })).optional(),
        // An empty list means "nothing found". A missing list means the scan did not finish.
        results: z.array(z.unknown()),
      }),
    )
    .min(1)
    .max(MAX_RUNS),
});

const resultSchema = z.object({
  ruleId: z.string(),
  level: z.string().optional(),
  message: z.object({ text: z.string().optional() }),
  locations: z
    .array(
      z.object({
        physicalLocation: z.object({
          artifactLocation: z.object({ uri: z.string() }),
          region: z
            .object({ startLine: z.number().optional(), endLine: z.number().optional() })
            .optional(),
        }),
      }),
    )
    .min(1),
  partialFingerprints: z.record(z.string(), z.unknown()).optional(),
});

type Rejection = 'malformed result' | 'unsafe path' | 'invalid value';

export interface ParseResult {
  findings: Finding[];
  /** Results that were refused. Never ignore them: a hidden result could be a real problem. */
  rejected: Rejection[];
}

function toLevel(level: string | undefined): Finding['level'] {
  if (level === 'error' || level === 'note') return level;
  return level === 'none' ? 'note' : 'warning';
}

function packageNameIn(tool: Tool, message: string): string | undefined {
  if (tool !== 'osv-scanner' && tool !== 'npm-audit' && tool !== 'trivy') return undefined;
  return /^Package:? '?(@?[^\s'@]{1,213})/.exec(message)?.[1];
}

export function parseSarif(tool: Tool, sarif: unknown, root: string): ParseResult {
  const { runs } = sarifSchema.parse(sarif);
  if (runs.some((run) => run.invocations?.some((i) => !i.executionSuccessful))) {
    throw new Error('The tool says that its scan failed');
  }
  if (runs.reduce((total, run) => total + run.results.length, 0) > MAX_RESULTS) {
    throw new Error(`More than ${String(MAX_RESULTS)} results`);
  }

  const findings: Finding[] = [];
  const rejected: Rejection[] = [];
  for (const run of runs) {
    const ruleLevels = new Map(
      [run.tool.driver, ...(run.tool.extensions ?? [])].flatMap((component) =>
        (component.rules ?? []).map((rule) => [rule.id, rule.defaultConfiguration?.level] as const),
      ),
    );
    for (const raw of run.results) {
      const result = resultSchema.safeParse(raw);
      const location = result.data?.locations[0]?.physicalLocation;
      if (!result.success || !location) {
        rejected.push('malformed result');
        continue;
      }
      const file = repoPath(location.artifactLocation.uri, root);
      if (file === null) {
        rejected.push('unsafe path');
        continue;
      }
      const { ruleId, level, partialFingerprints } = result.data;
      const message = cleanText(result.data.message.text ?? '', 1000);
      const startLine = location.region?.startLine;
      const finding = findingSchema.safeParse({
        tool,
        ruleId: cleanText(ruleId, 200),
        level: toLevel(level ?? ruleLevels.get(ruleId)),
        message,
        file,
        startLine,
        endLine: location.region?.endLine ?? startLine,
        commit: partialFingerprints?.commitSha,
        packageName: packageNameIn(tool, message),
      });
      if (finding.success) findings.push(finding.data);
      else rejected.push('invalid value');
    }
  }
  return { findings, rejected };
}
