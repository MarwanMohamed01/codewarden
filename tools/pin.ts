// Usage: node tools/pin.ts
// Saves the fingerprint of every tool of our MCP server. Run it only after you have read and accepted the
// change in apps/mcp/src/definitions.ts.
import { writeFileSync } from 'node:fs';
import { definitions } from '../apps/mcp/src/definitions.ts';
import { fingerprint } from '../packages/github-tools/src/fingerprint.ts';

const pins: [string, Record<string, string>][] = [];
for (const [access, tools] of definitions) {
  const entries = await Promise.all(
    tools.map(async (t): Promise<[string, string]> => [t.name, await fingerprint(t)]),
  );
  pins.push([access, Object.fromEntries(entries)]);
}
const file = new URL('../packages/github-tools/src/pins.json', import.meta.url);
writeFileSync(file, `${JSON.stringify(Object.fromEntries(pins), null, 2)}\n`);
console.log(pins);
