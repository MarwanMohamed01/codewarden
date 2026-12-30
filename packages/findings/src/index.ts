import { eslintToSarif, npmAuditToSarif, sonarToSarif } from './converters.ts';
import type { Tool } from './finding.ts';
import { type ParseResult, parseSarif } from './sarif.ts';

export { isFinding } from './check.ts';
export { type Finding, findingSchema, type Tool, tools } from './finding.ts';

/** GitHub also refuses SARIF files above 10 MB. */
const MAX_LENGTH = 10 * 1024 * 1024;

/**
 * Reads the output file of one tool. `root` is the folder that was scanned, because some tools write
 * full paths. Throws when the file as a whole cannot be trusted.
 */
export function readReport(tool: Tool, text: string, root: string): ParseResult {
  if (text.length > MAX_LENGTH) throw new Error('The report is larger than 10 MB');
  const json: unknown = JSON.parse(text);
  switch (tool) {
    case 'eslint':
      return parseSarif(tool, eslintToSarif(json), root);
    case 'npm-audit':
      return parseSarif(tool, npmAuditToSarif(json), root);
    case 'sonar':
      return parseSarif(tool, sonarToSarif(json), root);
    default:
      return parseSarif(tool, json, root);
  }
}
