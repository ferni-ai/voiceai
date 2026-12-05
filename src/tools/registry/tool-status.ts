/**
 * TOOL_STATUS_CONTRACT=on (#4661): every tool result says how it went, so an empty write is never
 * said as done.
 *
 * A tool that "worked" with nothing to show is the common way a model invents success: with an
 * error result it says so, but with an ok over an empty, partial or timed-out result it calls the
 * job done about half the time (arXiv 2609.14758). Example: the caller asks to put a note on
 * Friday, the calendar write returns success with an empty event id, and Ferni says "done, it's
 * on your calendar."
 *
 * Two halves:
 * - withToolStatus, a registry layer (registered-create.ts): on the SDK's own tool call, the
 *   result the model reads carries one status, read from the tool's own result shape
 *   (toolStatusOf). An object gains a `toolStatus` field; any other result a last
 *   "[toolStatus: …]" line. Errors pass through: they already reach the model as errors.
 * - statusFails, read by the action-claim gate (agents/personas/action-claims.ts resultState):
 *   a write tool's latest result that is not a plain ok counts as failed, so its claim ("booked",
 *   "sent", "on your calendar") is replaced by the honest line. A result with no status is judged
 *   by its shape, never waved through. Read-only tools carry no action kind, so they never block
 *   a claim.
 *
 * Exempt, always byte-identical: the same set as result-errors.ts (the crisis lane's tools and
 * sendSupportCall). Off: create() returns the very tool it built before. Logs carry the tool id
 * and the status, never words.
 *
 * @module tools/registry/tool-status
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { builtByRegister, resultLayerExempt, runnable, sdkToolRun } from './result-errors.js';
import type { Tool, ToolContext, ToolDefinition } from './types.js';

const log = createLogger({ module: 'tool-registry' });

type ToolStatus = 'ok' | 'ok_empty' | 'partial' | 'failed' | 'timeout';

function toolStatusContractOn(env: Env = process.env): boolean {
  return flagOn('TOOL_STATUS_CONTRACT', env);
}

const blank = (v: unknown): boolean =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
/** An id field: `id`, `eventId`, `messageId`. */
const ID_KEY = /^(?:id|\w+Id)$/;
const TIMED_OUT = /\btime(?:d)?[\s_-]?out\b/i;

/** Nothing came back: no value, an empty list or object, or ids that are all empty. */
function isEmpty(result: unknown): boolean {
  if (blank(result)) return true;
  if (Array.isArray(result)) return result.length === 0;
  if (typeof result !== 'object') return false;
  const fields = Object.entries(result as Record<string, unknown>);
  const ids = fields.filter(([key]) => ID_KEY.test(key));
  return fields.length === 0 || (ids.length > 0 && ids.every(([, value]) => blank(value)));
}

/** How a tool's own result went, read from its shape. */
function toolStatusOf(result: unknown): ToolStatus {
  if (result !== null && typeof result === 'object' && !Array.isArray(result)) {
    const r = result as Record<string, unknown>;
    if (r.timedOut === true || TIMED_OUT.test(typeof r.error === 'string' ? r.error : '')) {
      return 'timeout';
    }
    if (r.success === false || !blank(r.error)) return 'failed';
    if (r.partial === true || (Array.isArray(r.failed) && r.failed.length > 0)) return 'partial';
  }
  if (isEmpty(result)) return 'ok_empty';
  return 'ok';
}

/** The result as the model reads it, carrying its status. */
function withStatus(result: unknown, status: ToolStatus): unknown {
  if (typeof result === 'string') return `${result}\n[toolStatus: ${status}]`;
  if (result !== null && typeof result === 'object' && !Array.isArray(result)) {
    return { ...result, toolStatus: status };
  }
  return { result: result ?? null, toolStatus: status };
}

/** The status a result carries: the last mark, since the wrapper's own goes last. */
const MARK = /"?toolStatus"?\s*:\s*"?(ok_empty|ok|partial|failed|timeout)\b/g;

/** The status in a tool's output text, or, with none, what its shape says. */
function statusInOutput(text: string): ToolStatus {
  const marks = [...text.matchAll(MARK)];
  if (marks.length > 0) return marks[marks.length - 1][1] as ToolStatus;
  try {
    return toolStatusOf(JSON.parse(text));
  } catch {
    return toolStatusOf(text);
  }
}

/** A tool output that did not plainly work, read by the action-claim gate (action-claims.ts). */
export function statusFails(text: string, env: Env = process.env): boolean {
  return toolStatusContractOn(env) && statusInOutput(text) !== 'ok';
}

function wrapTool(t: unknown, toolId: string): unknown {
  if (!runnable(t)) return t;
  const execute = t.execute.bind(t);
  const withItsStatus = async (...args: unknown[]): Promise<unknown> => {
    const result = await execute(...args);
    if (!sdkToolRun(args[1]) || result instanceof Error) return result;
    const status = toolStatusOf(result);
    if (status !== 'ok') log.info({ toolId, status }, 'TOOL_STATUS');
    return withStatus(result, status);
  };
  return { ...t, execute: withItsStatus };
}

/**
 * The definition with each result's status added when TOOL_STATUS_CONTRACT is on (read each time a
 * tool is built). An exempt definition comes back as the same object.
 */
export function withToolStatus(definition: ToolDefinition, env?: Env): ToolDefinition {
  if (resultLayerExempt(definition) || builtByRegister(definition)) return definition;
  const build = definition.create;
  const create = (ctx: ToolContext): Tool => {
    const tool: unknown = build(ctx);
    return (toolStatusContractOn(env) ? wrapTool(tool, definition.id) : tool) as Tool;
  };
  return { ...definition, create };
}
