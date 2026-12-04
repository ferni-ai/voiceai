/**
 * ASYNC_TOOLS (#4666), the SDK side: the session's async toolset (@livekit/agents
 * AsyncToolset). It only translates; every decision (which tools, the ack, the filler,
 * duplicates, the outcome, crisis) is the port's (tools/execution/async-write-port.ts).
 *
 * Each named tool becomes an async tool that hands its run to the port: `ack` is the
 * tool's first output (RunContext.update), `whileWaiting` is RunContext.filler (it stops
 * when the write settles), and `write` is the original tool's execute.
 *
 * @module agents/model-provider/async-write-toolset
 */

import { llm } from '@livekit/agents';
import type { AsyncToolsetSpec, AsyncWriteAdapter } from '../../tools/execution/index.js';

/** A function tool, named or not (a call's tool list is keyed by name, its tools anonymous). */
function isFunctionTool(t: unknown): t is llm.FunctionTool {
  return llm.isTool(t) && 'execute' in t && typeof t.execute === 'function';
}

/** `tool` run async under `name`, its run handed to the port. */
function asyncTool(name: string, tool: llm.FunctionTool, spec: AsyncToolsetSpec): llm.FunctionTool {
  return llm.tool({
    name,
    description: tool.description,
    parameters: tool.parameters,
    execute: async (args: Parameters<llm.FunctionTool['execute']>[0], opts) =>
      spec.run({
        name,
        args,
        userData: opts.ctx.userData,
        ack: (text) => opts.ctx.update(text),
        whileWaiting: (filler, delay, work) => opts.ctx.filler(filler, { delay }, work),
        write: () => tool.execute(args, opts),
      }),
  });
}

/** The LiveKit async toolset for the port's session spec. */
export const liveKitAsyncWrites: AsyncWriteAdapter<llm.ToolContextEntry> = {
  toolset(spec) {
    const held = spec.names.flatMap((name) => {
      const tool = spec.tools[name];
      return isFunctionTool(tool) ? [asyncTool(name, tool, spec)] : [];
    });
    if (held.length === 0) return null;
    return llm.AsyncToolset.create({
      id: spec.id,
      tools: held,
      toolHandling: {
        asyncOptions: {
          replyAtTailTemplate: spec.replyTemplate,
          replyMaybeCoveredTemplate: spec.replyTemplate,
        },
      },
    });
  },
};
