import { z } from 'zod';

interface PlainResult {
  ruleId: string;
  level: 'error' | 'warning' | 'note';
  message: string;
  uri: string;
  startLine?: number | undefined;
  endLine?: number | undefined;
}

function toSarif(results: PlainResult[]): unknown {
  return {
    version: '2.1.0',
    runs: [
      {
        tool: { driver: {} },
        results: results.map(({ ruleId, level, message, uri, startLine, endLine }) => ({
          ruleId,
          level,
          message: { text: message },
          locations: [
            {
              physicalLocation: { artifactLocation: { uri }, region: { startLine, endLine } },
            },
          ],
        })),
      },
    ],
  };
}

/** SARIF paths are URIs, so special characters in a plain path must be encoded. */
function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

const eslintSchema = z.array(
  z.object({
    filePath: z.string(),
    messages: z.array(
      z.object({
        ruleId: z.string().nullable(),
        severity: z.union([z.literal(1), z.literal(2)]),
        message: z.string(),
        line: z.number().optional(),
        endLine: z.number().optional(),
      }),
    ),
  }),
);

export function eslintToSarif(json: unknown): unknown {
  const files = eslintSchema.parse(json);
  if (files.length === 0) throw new Error('ESLint checked no files');
  return toSarif(
    files.flatMap((file) =>
      file.messages.map((m) => ({
        // ESLint gives no rule when it cannot read a file.
        ruleId: m.ruleId ?? 'parse-error',
        level: m.severity === 2 ? ('error' as const) : ('warning' as const),
        message: m.message,
        uri: encodePath(file.filePath),
        startLine: m.line,
        endLine: m.endLine,
      })),
    ),
  );
}

const npmAuditSchema = z.object({
  auditReportVersion: z.literal(2),
  vulnerabilities: z.record(
    z.string(),
    z.object({
      via: z.array(
        z.union([
          // A name means: vulnerable only because it uses that other package.
          z.string(),
          z.object({
            source: z.number(),
            name: z.string(),
            title: z.string(),
            url: z.string(),
            severity: z.enum(['info', 'low', 'moderate', 'high', 'critical']),
          }),
        ]),
      ),
    }),
  ),
});

const npmLevels = {
  info: 'note',
  low: 'note',
  moderate: 'warning',
  high: 'error',
  critical: 'error',
} as const;

export function npmAuditToSarif(json: unknown): unknown {
  const report = npmAuditSchema.parse(json);
  return toSarif(
    Object.values(report.vulnerabilities).flatMap(({ via }) =>
      via
        .filter((v) => typeof v !== 'string')
        .map((v) => ({
          ruleId: /GHSA-[a-z0-9-]{14}$/.exec(v.url)?.[0] ?? `npm-${String(v.source)}`,
          level: npmLevels[v.severity],
          message: `Package '${v.name}': ${v.title}`,
          uri: 'package-lock.json',
        })),
    ),
  );
}

const sonarSchema = z.object({
  issues: z.array(
    z.object({
      rule: z.string(),
      severity: z.string().optional(),
      component: z.string(),
      message: z.string(),
      textRange: z.object({ startLine: z.number(), endLine: z.number() }).optional(),
    }),
  ),
  hotspots: z.array(
    z.object({
      ruleKey: z.string(),
      component: z.string(),
      message: z.string(),
      line: z.number().optional(),
    }),
  ),
  duplications: z.array(
    z.object({ component: z.string(), startLine: z.number(), endLine: z.number() }),
  ),
});

/** Sonar writes "project:path". A component without a path is the project itself. */
function sonarPath(component: string): string {
  return encodePath(component.slice(component.indexOf(':') + 1));
}

/** Reads the file that tools/fetch-sonar.ts writes: { issues, hotspots, duplications }. */
export function sonarToSarif(json: unknown): unknown {
  const { issues, hotspots, duplications } = sonarSchema.parse(json);
  return toSarif([
    ...issues.map((i) => ({
      ruleId: i.rule,
      level:
        i.severity === 'BLOCKER' || i.severity === 'CRITICAL'
          ? ('error' as const)
          : i.severity === 'INFO'
            ? ('note' as const)
            : ('warning' as const),
      message: i.message,
      uri: sonarPath(i.component),
      startLine: i.textRange?.startLine,
      endLine: i.textRange?.endLine,
    })),
    ...hotspots.map((h) => ({
      ruleId: h.ruleKey,
      level: 'warning' as const,
      message: h.message,
      uri: sonarPath(h.component),
      startLine: h.line,
      endLine: h.line,
    })),
    ...duplications.map((d) => ({
      ruleId: 'duplication',
      level: 'note' as const,
      message: 'These lines are a copy of other lines',
      uri: sonarPath(d.component),
      startLine: d.startLine,
      endLine: d.endLine,
    })),
  ]);
}
