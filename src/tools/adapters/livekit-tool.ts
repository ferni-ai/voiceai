/**
 * L1 LiveKit Function-Tool Adapter.
 *
 * Implements the L3:agency `ToolFactory` port (`src/tools/ports/tool-factory.ts`) using
 * `@livekit/agents`'s `llm.tool()`, isolating vendor SDK coupling to L1.
 *
 * @module tools/adapters/livekit-tool
 */

import { llm } from '@livekit/agents';
import type { z } from 'zod';
import {
  registerToolFactory,
  type ToolExecutionOptions,
  type ToolFactory,
  type ToolSpec,
} from '../ports/tool-factory.js';
import type { Tool } from '../registry/types.js';

const createLiveKitTool: ToolFactory = <
  Schema extends z.ZodTypeAny | undefined = z.ZodTypeAny | undefined,
  Result = unknown,
>(
  spec: ToolSpec<Schema, Result>
): Tool => {
  if (!spec.parameters) {
    const executeNoParams = spec.execute as (
      args: Record<string, never>,
      opts: ToolExecutionOptions
    ) => Promise<Result> | Result;
    return llm.tool({
      description: spec.description,
      execute: async (args, opts) => executeNoParams(args, opts),
    });
  }

  const parameters: z.ZodTypeAny = spec.parameters;
  const executeWithParams = spec.execute as (
    args: z.infer<z.ZodTypeAny>,
    opts: ToolExecutionOptions
  ) => Promise<Result> | Result;

  return llm.tool({
    description: spec.description,
    parameters,
    execute: async (args, opts) => executeWithParams(args, opts),
  });
};

/** Register the LiveKit `llm.tool` adapter on the L3 `ToolFactory` port. */
export function installLiveKitToolFactory(): void {
  registerToolFactory(createLiveKitTool);
}
