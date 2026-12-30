import { z } from 'zod';

export const tools = [
  'eslint',
  'knip',
  'semgrep',
  'codeql',
  'gitleaks',
  'osv-scanner',
  'npm-audit',
  'trivy',
  'sonar',
] as const;

export type Tool = (typeof tools)[number];

const line = z.int().min(1).max(10_000_000);

/** One problem reported by one tool. Every text in it is untrusted data, never an instruction. */
export const findingSchema = z
  .strictObject({
    tool: z.enum(tools),
    ruleId: z.string().min(1).max(200),
    level: z.enum(['error', 'warning', 'note']),
    message: z.string().max(1000),
    file: z.string().min(1).max(500),
    startLine: line.optional(),
    endLine: line.optional(),
    /** Set when the problem is in an old commit. */
    commit: z
      .string()
      .regex(/^[0-9a-f]{40}$/)
      .optional(),
    /** Set when the problem is a vulnerable package. */
    packageName: z.string().max(214).optional(),
  })
  .refine((f) => f.endLine === undefined || f.endLine >= (f.startLine ?? Infinity), {
    error: 'endLine is before startLine',
  });

export type Finding = z.infer<typeof findingSchema>;
