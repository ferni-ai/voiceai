/**
 * ASYNC_TOOLS (#4666): the single-agent session is built with the port's async session options,
 * so slow writes run from the session toolset. createAgentSession builds a live session (too
 * heavy for a unit row), so this reads session-creator.ts, as base-turn-handling.test.ts does.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SPREAD = '...asyncSessionOptions(liveKitAsyncWrites, sessionTools ?? {}),';

/** The options object createAgentSession passes to `new voice.AgentSession`, comments dropped. */
function agentSessionOptions(): string {
  const source = readFileSync(join(import.meta.dirname, '..', 'session-creator.ts'), 'utf8');
  const code = source
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');
  return /new voice\.AgentSession\(\{\n([\s\S]*?)\n {2}\}\);/.exec(code)?.[1] ?? '';
}

describe('createAgentSession and ASYNC_TOOLS', () => {
  it('spreads the async session options into the AgentSession it builds', () => {
    const options = agentSessionOptions();
    expect(options).toContain('turnHandling: buildAgentSessionTurnHandling('); // the block was found
    expect(options.split('\n').map((line) => line.trim())).toContain(SPREAD);
  });
});
