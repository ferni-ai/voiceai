/**
 * crisis-tool-line.ts on its own: which requests follow a crisis tool, and what the reply after
 * one gets when it says nothing, fails, or is cut by the caller. All lines are fictional.
 */
import { describe, expect, it } from 'vitest';
import { llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { getCrisisFallbackResponse } from '../../../tools/semantic-router/domain-bridge/fallbacks.js';
import { holdFor } from '../crisis-gate-hold.js';
import { BRIDGES } from '../lookup-bridge.js';
import { followsCrisisTool, withCrisisToolLine } from '../crisis-tool-line.js';

const ON = { CRISIS_TOOL_NEVER_SILENT: 'on' };
const WORDS = getCrisisFallbackResponse();
const CRISIS_RESULT = '📞 988 Suicide & Crisis Lifeline: call or text 988, any time.';

let n = 0;
function request(...tools: Array<[string, string]>): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'user', content: 'is there a number i can call' });
  for (const [name, output] of tools) {
    const callId = `t${++n}`;
    ctx.insert([
      llm.FunctionCall.create({ callId, name, args: '{}' }),
      llm.FunctionCallOutput.create({ callId, name, output, isError: false }),
    ]);
  }
  return ctx;
}

const toolCall = (name: string): llm.ChatChunk => ({
  id: 'r',
  delta: {
    role: 'assistant',
    toolCalls: [llm.FunctionCall.create({ callId: 'next', name, args: '{}' })],
  },
});

function streamOf(chunks: unknown[], error?: Error): ReadableStream<unknown> {
  return new ReadableStream<unknown>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      if (error) controller.error(error);
      else controller.close();
    },
  });
}

async function collect(stream: ReadableStream<unknown> | null): Promise<unknown[]> {
  const out: unknown[] = [];
  if (!stream) return out;
  for await (const chunk of stream as unknown as AsyncIterable<unknown>) out.push(chunk);
  return out;
}

describe('followsCrisisTool', () => {
  it('a safety tool result naming 988 ends the request: true, in any position among the trailing tools', () => {
    expect(followsCrisisTool(request(['provideCrisisResources', CRISIS_RESULT]))).toBe(true);
    expect(
      followsCrisisTool(
        request(['quickCrisisResources', CRISIS_RESULT], ['getWeather', 'Sunny and 72.'])
      )
    ).toBe(true);
  });

  it('a reply already given after the tool: false, the reply asked for is not the one after it', () => {
    const ctx = request(['provideCrisisResources', CRISIS_RESULT]);
    ctx.addMessage({ role: 'assistant', content: "I'm here. You can call or text 988 any time." });
    expect(followsCrisisTool(ctx)).toBe(false);
  });

  it('a tool outside SAFETY_TOOLS naming 988, a crisis tool that did its job with no 988, or no tool: false', () => {
    expect(followsCrisisTool(request(['searchWeb', 'A page about the 988 Lifeline.']))).toBe(false);
    expect(
      followsCrisisTool(request(['guideGroundingExercise', 'Name five things you see.']))
    ).toBe(false);
    expect(followsCrisisTool(request())).toBe(false);
  });

  it('a crisis tool result that failed: true, empty, whitespace, an error, or a structured failure', () => {
    expect(followsCrisisTool(request(['provideCrisisResources', '']))).toBe(true);
    expect(followsCrisisTool(request(['quickCrisisResources', '  \n ']))).toBe(true);
    expect(
      followsCrisisTool(failedWith('quickCrisisResources', 'An internal error occurred'))
    ).toBe(true);
    expect(
      followsCrisisTool(request(['createSafetyPlan', '{"success":false,"error":"save failed"}']))
    ).toBe(true);
    expect(followsCrisisTool(request(['deEscalateAnxiety', '{"error":"timed out"}']))).toBe(true);
    expect(followsCrisisTool(request(['deEscalateAnxiety', '{"success":true,"error":null}']))).toBe(
      false
    );
  });

  it('financial help is never a crisis line, empty, failed or not: false, by tool and by branch', () => {
    expect(
      followsCrisisTool(request(['findFinancialAssistance', 'Call 211 for help with rent.']))
    ).toBe(false);
    expect(followsCrisisTool(request(['findFinancialAssistance', '']))).toBe(false);
    expect(
      followsCrisisTool(failedWith('findFinancialAssistance', 'An internal error occurred'))
    ).toBe(false);
    const financial = '{"crisisType":"financial-crisis","urgency":"soon"}';
    expect(followsCrisisTool(failedWith('provideCrisisResources', '', financial, false))).toBe(
      false
    );
    // The same tool on a crisis branch still counts.
    const suicide = '{"crisisType":"suicide-self-harm","urgency":"immediate"}';
    expect(followsCrisisTool(failedWith('provideCrisisResources', '', suicide, false))).toBe(true);
  });
});

/** One tool call and its result, with the call's arguments and the result's error mark. */
function failedWith(name: string, output: string, args = '{}', isError = true): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'user', content: 'is there a number i can call' });
  const callId = `f${++n}`;
  ctx.insert([
    llm.FunctionCall.create({ callId, name, args }),
    llm.FunctionCallOutput.create({ callId, name, output, isError }),
  ]);
  return ctx;
}

describe('withCrisisToolLine', () => {
  const after = request(['provideCrisisResources', CRISIS_RESULT]);

  it('off: the same stream, untouched', () => {
    const reply = streamOf([]);
    expect(withCrisisToolLine(after, reply, {})).toBe(reply);
    expect(withCrisisToolLine(after, reply, { CRISIS_TOOL_NEVER_SILENT: 'off' })).toBe(reply);
  });

  it('on: no reply stream at all gets the words', async () => {
    expect(await collect(withCrisisToolLine(after, null, ON) as never)).toEqual([WORDS]);
  });

  it('on: a reply that calls another tool gets nothing: a reply follows that one', async () => {
    const chunk = toolCall('createSafetyPlan');
    expect(await collect(withCrisisToolLine(after, streamOf([chunk]), ON) as never)).toEqual([
      chunk,
    ]);
  });

  it("on: LOOKUP_BRIDGE's filler alone is not a reply: the words follow it", async () => {
    const bridge = `${BRIDGES[0]} `;
    const out = await collect(withCrisisToolLine(after, streamOf([bridge]), ON) as never);
    expect(out).toEqual([bridge, ` ${WORDS}`]);
  });

  it('on: a reply stream that fails before any word gets the words and ends cleanly', async () => {
    const failing = streamOf([], new TypeError('the model stream broke'));
    expect(await collect(withCrisisToolLine(after, failing, ON) as never)).toEqual([WORDS]);
  });

  it("on: the fail-closed hold's dropped reply (the hold's stream errors) gets the words", async () => {
    const held = holdFor({ CRISIS_GATE_FAIL_CLOSED: 'on' })(
      streamOf(['Sounds good.']),
      Promise.reject(new RangeError('the read failed')),
      async () => null
    );
    const out = await collect(withCrisisToolLine(after, held, ON) as never);
    expect(out).not.toContain('Sounds good.');
    expect(out).toEqual([WORDS]);
  });

  it('on: a barge-in (an abort) is never spoken into: the abort goes on', async () => {
    const abort = new Error('the caller spoke');
    abort.name = 'AbortError';
    await expect(collect(withCrisisToolLine(after, streamOf([], abort), ON) as never)).rejects.toBe(
      abort
    );
  });
});
