import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { installLiveKitToolFactory } from '../adapters/livekit-tool.js';
import { defineTool, registerToolFactory } from '../ports/tool-factory.js';

describe('L3 ToolFactory port & L1 LiveKit adapter', () => {
  afterEach(() => {
    installLiveKitToolFactory();
  });

  it('throws a clear error when defineTool is called without an installed factory', () => {
    registerToolFactory(null);
    expect(() =>
      defineTool({
        description: 'Unwired tool',
        parameters: z.object({}),
        execute: async () => 'ok',
      })
    ).toThrow(/ToolFactory port is not installed/i);
  });

  it('delegates to a custom hexagonal factory without touching LiveKit', async () => {
    const fakeFactory = vi.fn((spec) => ({ kind: 'custom-port-tool', spec }));
    registerToolFactory(fakeFactory);

    const built = defineTool({
      description: 'Greet caller',
      parameters: z.object({ name: z.string() }),
      execute: async ({ name }) => `hi ${name}`,
    });

    expect(fakeFactory).toHaveBeenCalledTimes(1);
    expect(built).toMatchObject({ kind: 'custom-port-tool' });
  });

  it('produces valid @livekit/agents function tools accepted by llm.ToolContext when L1 adapter is installed', () => {
    installLiveKitToolFactory();
    const sdkTool = defineTool({
      description: 'Sample migrated tool',
      parameters: z.object({ topic: z.string() }),
      execute: async ({ topic }) => `topic:${topic}`,
    });
    expect(() => new llm.ToolContext({ sampleTool: sdkTool } as never)).not.toThrow();
  });
});
