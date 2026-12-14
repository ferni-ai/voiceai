/**
 * CRISIS_TOOL_NEVER_SILENT (off by default): the reply after a crisis tool is never silence.
 *
 * The crisis tools only return text (provideCrisisResources, quickCrisisResources): the caller
 * hears the 988 line only if the model's next generation, the reply after the tool's result,
 * says it. Gemini can return that generation empty (tool-lead-in.ts), and NEVER_SILENT's line
 * never names 988. With the flag on, a reply that follows a crisis tool's result, and says
 * nothing, gets the crisis tool's own fallback words (getCrisisFallbackResponse) in code.
 *
 * Which tools count comes from one source: SAFETY_TOOLS (unverified-turn-tools.ts, pinned to the
 * crisis and human-transfer domains), less financial help (findFinancialAssistance, and
 * provideCrisisResources' financial-crisis branch: 211, not a crisis line), named by tool and
 * branch. A result counts when it names 988, or when it failed: empty, whitespace, an error (the
 * tool threw), or a structured failure ({ success: false } or an error field). An empty or failed
 * crisis result is a failure, and the line still goes out. Only the tool items that end the
 * request count: the reply being asked for is the one after them.
 *
 * Only adds, never twice: a reply with any words, or one that calls another tool (a reply follows
 * that one), is untouched; LOOKUP_BRIDGE's filler ("Okay, got it.") alone is not a reply. A reply
 * stream that fails, the crisis gate's fail-closed hold included, gets the words after what it
 * said and ends cleanly; a barge-in (an abort) is never spoken into.
 *
 * @module CrisisToolLine
 */

import { TransformStream, type ReadableStream } from 'node:stream/web';
import { flagOn, type Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import { names988, withMissingEnding } from '../../services/safety/index.js';
import { getCrisisFallbackResponse } from '../../tools/semantic-router/domain-bridge/index.js';
import { BRIDGES } from './lookup-bridge.js';
import { SAFETY_TOOLS } from './unverified-turn-tools.js';

interface ToolItem {
  type?: string;
  name?: string;
  callId?: string;
  args?: unknown;
  output?: unknown;
  isError?: boolean;
}

/** The tool calls and results that end the request: the reply asked for follows them. */
function trailingToolItems(request: { items: readonly unknown[] }): ToolItem[] {
  const trailing: ToolItem[] = [];
  for (let i = request.items.length - 1; i >= 0; i -= 1) {
    const item = request.items[i] as ToolItem;
    if (item?.type !== 'function_call' && item?.type !== 'function_call_output') break;
    trailing.push(item);
  }
  return trailing;
}

/** One argument of a call, from its JSON; undefined when the call or the argument is missing. */
function argOf(call: ToolItem | undefined, key: string): unknown {
  if (typeof call?.args !== 'string') return undefined;
  try {
    return (JSON.parse(call.args) as Record<string, unknown> | null)?.[key];
  } catch {
    return undefined;
  }
}

/** Financial help is not a crisis line (211): by tool, and by provideCrisisResources' branch. */
const financialHelp = (result: ToolItem, call: ToolItem | undefined): boolean =>
  result.name === 'findFinancialAssistance' ||
  (result.name === 'provideCrisisResources' && argOf(call, 'crisisType') === 'financial-crisis');

/** A result that did not do its job: an error, nothing, or a structured failure. */
function failed(result: ToolItem): boolean {
  if (result.isError === true || typeof result.output !== 'string') return true;
  const text = result.output.trim();
  if (text === '') return true;
  if (!text.startsWith('{')) return false;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown> | null;
    const error = parsed?.error;
    return (
      parsed?.success === false ||
      (typeof error === 'string' && error.trim() !== '') ||
      (typeof error === 'object' && error !== null)
    );
  } catch {
    return false;
  }
}

/** A crisis tool's result, naming 988 or failed, ends the request. */
export function followsCrisisTool(request: { items: readonly unknown[] }): boolean {
  const trailing = trailingToolItems(request);
  const callOf = (result: ToolItem): ToolItem | undefined =>
    trailing.find((item) => item.type === 'function_call' && item.callId === result.callId);
  return trailing.some(
    (item) =>
      item.type === 'function_call_output' &&
      SAFETY_TOOLS.has(item.name ?? '') &&
      !financialHelp(item, callOf(item)) &&
      (failed(item) || names988(item.output as string))
  );
}

/** Words that count as a reply: not nothing, and not only LOOKUP_BRIDGE's beat filler. */
const saidSomething = (said: string): boolean => {
  const words = said.trim();
  return words !== '' && !(BRIDGES as readonly string[]).includes(words);
};

/** A chunk that asks for a tool: another generation follows it. */
const callsTool = (chunk: unknown): boolean =>
  ((chunk as { delta?: { toolCalls?: unknown[] } } | null)?.delta?.toolCalls?.length ?? 0) > 0;

/**
 * The reply, with the crisis tool's words when it follows a crisis tool and says nothing; any
 * other reply, or the flag off, the same stream untouched.
 */
export function withCrisisToolLine<T>(
  request: { items: readonly unknown[] },
  reply: ReadableStream<T> | null,
  env: Env = process.env
): ReadableStream<T | string> | null {
  if (!flagOn('CRISIS_TOOL_NEVER_SILENT', env) || !followsCrisisTool(request)) return reply;
  let calledTool = false;
  const watched = reply?.pipeThrough(
    new TransformStream<T, T>({
      transform(chunk, controller) {
        calledTool ||= callsTool(chunk);
        controller.enqueue(chunk);
      },
    })
  );
  const words = getCrisisFallbackResponse();
  return withMissingEnding(watched ?? null, [
    { present: (said) => calledTool || saidSomething(said), words },
  ]);
}
