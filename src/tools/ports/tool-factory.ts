/**
 * Vendor-neutral tool factory port for L3:agency domain tools.
 *
 * Domain tools under `src/tools/domains/` define their descriptions, Zod parameter schemas,
 * and execute handlers through `defineTool()` without importing `@livekit/agents` directly.
 * The L1 adapter (`src/tools/adapters/livekit-tool.ts`) installs the LiveKit `llm.tool`
 * implementation from each composition root that builds tools: the call process
 * (`src/agents/gce/job-executor.ts`), the tool service (`src/services/tool-service/server.ts`),
 * the CLI's tool runner (`apps/cli/src/commands/tools/tools.ts`) and the vitest setup file
 * (`src/tests/setup.ts`). With nothing installed, `defineTool` throws.
 *
 * @module tools/ports/tool-factory
 */

import type { z } from 'zod';
import type { Tool } from '../registry/types.js';

/** Vendor-neutral runtime context passed inside tool execution options. */
interface ToolRunContext {
  readonly userData: unknown;
  readonly session?: unknown;
}

/** Vendor-neutral execution options forwarded from the host voice runtime. */
export interface ToolExecutionOptions {
  readonly ctx: ToolRunContext;
  readonly toolCallId: string;
  readonly abortSignal: AbortSignal;
}

export interface ToolSpec<
  Schema extends z.ZodTypeAny | undefined = z.ZodTypeAny | undefined,
  Result = unknown,
> {
  readonly description: string;
  readonly parameters?: Schema;
  readonly execute: (
    args: Schema extends z.ZodTypeAny ? z.infer<Schema> : Record<string, unknown>,
    opts: ToolExecutionOptions
  ) => Promise<Result> | Result;
}

export type ToolFactory = <
  Schema extends z.ZodTypeAny | undefined = z.ZodTypeAny | undefined,
  Result = unknown,
>(
  spec: ToolSpec<Schema, Result>
) => Tool;

let installedFactory: ToolFactory | null = null;

/** Install (or clear in tests) the L1 function-tool factory implementation. */
export function registerToolFactory(factory: ToolFactory | null): void {
  installedFactory = factory;
}

/** Build a runtime function tool through the installed L1 tool factory port. */
export function defineTool<Schema extends z.ZodTypeAny | undefined = undefined, Result = unknown>(
  spec: ToolSpec<Schema, Result>
): Tool {
  if (!installedFactory) {
    throw new Error(
      'ToolFactory port is not installed: call installLiveKitToolFactory() during startup.'
    );
  }
  return installedFactory(spec);
}
