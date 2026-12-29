/**
 * CRISIS_TOOL_THROW_KEEPS_988 (#4806): a crisis or human-transfer tool that throws, or comes back
 * empty, gives the crisis line through the layers register() puts on every tool. Off, a throw
 * reaches the caller as on main. Fictional tools and arguments only.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const logger = vi.hoisted(() => ({ throwOnInfo: false }));
vi.mock('../../../utils/safe-logger.js', async (load) => {
  const real = await load<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...real,
    getLogger: () => {
      const base = real.getLogger();
      return new Proxy(base, {
        get: (target, key, receiver) =>
          key === 'info' && logger.throwOnInfo
            ? () => {
                throw new Error('fictional logger outage');
              }
            : Reflect.get(target, key, receiver),
      });
    },
  };
});

import { definitions as crisisDefinitions } from '../../domains/crisis/index.js';
import { registeredCreate } from '../registered-create.js';
import type { Tool, ToolContext, ToolDefinition } from '../types.js';

const FLAG = 'CRISIS_TOOL_THROW_KEEPS_988';
const CTX = {
  sessionId: 'session-fictional',
  userId: 'user-fictional',
  agentId: 'ferni',
} as ToolContext;

type Run = (args: unknown, opts?: unknown) => Promise<unknown>;
const runOf = (def: ToolDefinition): Run => {
  const tool = registeredCreate(def)(CTX) as Tool & { execute: Run };
  return (args) => tool.execute(args, {});
};

const fictional = (domain: string, execute: () => Promise<unknown>): ToolDefinition =>
  ({
    id: `fictional_${domain}_tool`,
    domain,
    create: () => ({ description: 'fictional', execute }) as unknown as Tool,
  }) as unknown as ToolDefinition;

const textOf = (result: unknown): string =>
  typeof result === 'string' ? result : String((result as { error?: unknown }).error ?? '');

afterEach(() => {
  vi.unstubAllEnvs();
  logger.throwOnInfo = false;
});

describe(FLAG, () => {
  const findSafeResources = crisisDefinitions.find((d) => d.id === 'findSafeResources');
  const args = { needType: 'shelter', urgency: 'soon' };

  it('off: a crisis tool that throws still throws, as on main', async () => {
    logger.throwOnInfo = true;
    await expect(runOf(findSafeResources as ToolDefinition)(args)).rejects.toThrow(
      'fictional logger outage'
    );
  });

  it('on: a real crisis tool that throws gives the 988 line', async () => {
    vi.stubEnv(FLAG, 'on');
    logger.throwOnInfo = true;
    const result = await runOf(findSafeResources as ToolDefinition)(args);
    expect(textOf(result)).toMatch(/\b988\b/);
  });

  it('on: typed as a failure when CRISIS_TOOL_TYPED_FAILURE is on', async () => {
    vi.stubEnv(FLAG, 'on');
    vi.stubEnv('CRISIS_TOOL_TYPED_FAILURE', 'on');
    logger.throwOnInfo = true;
    const result = await runOf(findSafeResources as ToolDefinition)(args);
    expect(result).toMatchObject({ success: false });
    expect(textOf(result)).toMatch(/\b988\b/);
  });

  it('on: an empty result from a human-transfer tool gives the 988 line', async () => {
    vi.stubEnv(FLAG, 'on');
    for (const empty of [undefined, null, '', '   ']) {
      const result = await runOf(fictional('human-transfer', async () => empty))({});
      expect(textOf(result), String(empty)).toMatch(/\b988\b/);
    }
  });

  it('on: a crisis tool result with words is unchanged', async () => {
    vi.stubEnv(FLAG, 'on');
    const words = await runOf(findSafeResources as ToolDefinition)(args);
    vi.unstubAllEnvs();
    expect(words).toEqual(await runOf(findSafeResources as ToolDefinition)(args));
    expect(textOf(words)).toContain('211');
  });

  it('on: a tool outside the crisis domains still throws', async () => {
    vi.stubEnv(FLAG, 'on');
    const run = runOf(
      fictional('weather', async () => {
        throw new Error('fictional weather outage');
      })
    );
    await expect(run({})).rejects.toThrow('fictional weather outage');
  });

  it('on: through the SDK the model reads the 988 line, not an internal error', async () => {
    vi.stubEnv(FLAG, 'on');
    logger.throwOnInfo = true;
    const output = await runOf(findSafeResources as ToolDefinition)(args);
    type Out = { toolCallOutput?: { output: string; isError: boolean } };
    const dist = dirname(createRequire(import.meta.url).resolve('@livekit/agents'));
    const { createToolOutput } = (await import(
      pathToFileURL(join(dist, 'voice', 'generation.js')).href
    )) as { createToolOutput: (p: unknown) => Out };
    const toolCall = {
      type: 'function_call',
      callId: 'call-1',
      name: 'findSafeResources',
      args: '{}',
    };
    const out = createToolOutput({ toolCall, output });
    expect(out.toolCallOutput?.output).toMatch(/\b988\b/);
    expect(out.toolCallOutput?.output).not.toMatch(/internal error/i);
  });
});
