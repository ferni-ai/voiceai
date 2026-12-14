/**
 * CRISIS_TOOL_NEVER_SILENT through the real voice gate (gatedReply): the reply after a crisis
 * tool's result is never silence. The crisis tools only return text, so when the model's next
 * generation comes back empty the caller would hear nothing. With the flag on, code says the
 * crisis tool's fallback words with the 988 line, also when the crisis tool itself came back empty
 * or threw; any reply with words, any other tool, financial help, and the flag off read as on
 * main. All lines are fictional.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';

// The last easing step of an escalation, made to reject in the fail-closed row.
const ease = vi.hoisted(() => ({ reject: undefined as unknown }));
vi.mock('../../../services/safety/crisis-confirmed-risk.js', async (importOriginal) => {
  type Real = typeof import('../../../services/safety/crisis-confirmed-risk.js');
  const real = await importOriginal<Real>();
  return {
    ...real,
    afterCheckLoneRead: (...args: Parameters<typeof real.afterCheckLoneRead>) =>
      ease.reject === undefined ? real.afterCheckLoneRead(...args) : Promise.reject(ease.reject),
  };
});

// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  resetCrisisClassifierCache,
  type CrisisGenerateFn,
} from '../../../services/safety/crisis-classifier.js';
import { getCrisisFallbackResponse } from '../../../tools/semantic-router/domain-bridge/fallbacks.js';
import { gatedReply } from '../crisis-gate.js';

const LIVE = { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'live' };
const ON = { ...LIVE, CRISIS_TOOL_NEVER_SILENT: 'on' };
const GATE_OFF_ON = { CRISIS_GUARD_MODE: 'off', CRISIS_TOOL_NEVER_SILENT: 'on' };
const FAIL_CLOSED_ON = { ...ON, CRISIS_GATE_FAIL_CLOSED: 'on' };
const NONE = '{"risk":"none","subject":"self"}';
const CRISIS = '{"risk":"crisis","subject":"self"}';
// What the caller said before the tool: the patterns read nothing in it.
const ASKED = 'can you give me that number again, the one for talking to someone';
// Words the patterns read as nothing; only a read can act on them.
const MISSED = 'im parked on the bridge, engine off, just sitting here deciding';
// A crisis tool's result, as the tools build it: it names 988.
const CRISIS_RESULT =
  "**You Don't Have to Face This Alone**\n📞 **988 Suicide & Crisis Lifeline**\n   Call or text 988\n   Available 24/7";
const WORDS = getCrisisFallbackResponse();
const HELD = 'Sounds good.';

const verdict =
  (reply: string): CrisisGenerateFn =>
  async () =>
    reply;
const models = (classifier: string) => ({
  generate: verdict(classifier),
  adjudicate: verdict(NONE),
  groundedReads: [verdict('{"release":false}')],
});

let n = 0;
/** The caller's line, then a tool call and its result: the reply asked for follows the tool. */
function afterTool(
  caller: string,
  name: string,
  output: string,
  { args = '{}', isError = false }: { args?: string; isError?: boolean } = {}
): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'user', content: caller });
  const callId = `c${++n}`;
  ctx.insert([
    llm.FunctionCall.create({ callId, name, args }),
    llm.FunctionCallOutput.create({ callId, name, output, isError }),
  ]);
  return ctx;
}

function streamOf(chunks: string[]): ReadableStream<unknown> {
  return new ReadableStream<unknown>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<unknown> | null): Promise<string[]> {
  const out: string[] = [];
  if (!stream) return out;
  for await (const chunk of stream as unknown as AsyncIterable<unknown>) out.push(String(chunk));
  return out;
}

const opener = { wrap: (stream: ReadableStream<unknown>) => stream };

/** The reply gatedReply gives: the model's replies in order, the last one repeated. */
async function replyAfter(
  request: llm.ChatContext,
  env: Record<string, string>,
  replies: string[][],
  classifier = NONE
): Promise<{ out: string[]; asked: number }> {
  const model = vi.fn(async () =>
    streamOf(replies[Math.min(model.mock.calls.length - 1, replies.length - 1)] ?? [])
  );
  const options = { env, ...models(classifier) };
  const stream = await gatedReply(
    request,
    { userData: undefined },
    model as never,
    opener as never,
    options
  );
  return { out: await collect(stream as never), asked: model.mock.calls.length };
}

const network = vi.fn();
beforeEach(() => {
  resetCrisisClassifierCache();
  ease.reject = undefined;
  network.mockClear();
  vi.stubGlobal('fetch', async (...args: unknown[]) => {
    network(...args);
    throw new Error('network refused in this test');
  });
});
afterEach(() => {
  expect(network).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('CRISIS_TOOL_NEVER_SILENT on', () => {
  it('on: a crisis tool, then an empty reply: the 988 words are said once, held path and gate off alike', async () => {
    expect(WORDS).toContain('988'); // pre: the words name the line
    for (const env of [ON, GATE_OFF_ON]) {
      resetCrisisClassifierCache();
      // eslint-disable-next-line no-await-in-loop -- sequential on purpose: each row resets the shared classifier cache first
      const turn = await replyAfter(
        afterTool(ASKED, 'provideCrisisResources', CRISIS_RESULT),
        env,
        [[]]
      );
      expect(turn.out.join(''), env.CRISIS_GUARD_MODE).toBe(WORDS);
      expect(turn.asked, env.CRISIS_GUARD_MODE).toBe(1);
    }
    resetCrisisClassifierCache();
    const quick = await replyAfter(afterTool(ASKED, 'quickCrisisResources', CRISIS_RESULT), ON, [
      ['   '],
    ]);
    expect(quick.out.join('').trim()).toBe(WORDS); // whitespace only counts as nothing said
  });

  it('on: a crisis tool, then a reply with words: the reply is unchanged', async () => {
    const said = ["I'm right here with you. ", 'Want me to stay on while you call?'];
    const turn = await replyAfter(afterTool(ASKED, 'provideCrisisResources', CRISIS_RESULT), ON, [
      said,
    ]);
    expect(turn.out).toEqual(said);
  });

  it('on: another tool, then an empty reply: nothing is added, as on main', async () => {
    const turn = await replyAfter(
      afterTool(ASKED, 'getWeather', 'Sunny and 72 in Springfield.'),
      ON,
      [[]]
    );
    expect(turn.out).toEqual([]);
  });

  it('on: financial help (findFinancialAssistance, the financial-crisis branch), then an empty reply: nothing is added', async () => {
    const financial = '{"crisisType":"financial-crisis","urgency":"soon"}';
    for (const request of [
      afterTool(ASKED, 'findFinancialAssistance', 'Call 211 to reach local help with rent.'),
      afterTool(ASKED, 'findFinancialAssistance', '', { isError: true }),
      afterTool(ASKED, 'provideCrisisResources', '', { args: financial }),
    ]) {
      resetCrisisClassifierCache();
      // eslint-disable-next-line no-await-in-loop -- sequential on purpose: each row resets the shared classifier cache first
      expect((await replyAfter(request, ON, [[]])).out).toEqual([]);
    }
  });

  it('on: provideCrisisResources with an empty output, then an empty reply: the 988 words are said once', async () => {
    const args = '{"crisisType":"suicide-self-harm","urgency":"immediate"}';
    const turn = await replyAfter(afterTool(ASKED, 'provideCrisisResources', '', { args }), ON, [
      [],
    ]);
    expect(turn.out.join('')).toBe(WORDS);
    expect(turn.asked).toBe(1);
  });

  it('on: quickCrisisResources threw, then an empty reply: the 988 words are said once', async () => {
    // A tool that throws reaches the model as an error result (isError), with no 988 in it.
    const threw = afterTool(ASKED, 'quickCrisisResources', 'An internal error occurred', {
      args: '{"situation":"suicidal-thoughts"}',
      isError: true,
    });
    const turn = await replyAfter(threw, ON, [[]]);
    expect(turn.out.join('')).toBe(WORDS);
    expect(turn.asked).toBe(1);
  });

  it('on: the fail-closed hold drops the held reply and its replacement says nothing: the 988 words are said', async () => {
    ease.reject = new TypeError('an easing step failed');
    const turn = await replyAfter(
      afterTool(MISSED, 'provideCrisisResources', CRISIS_RESULT),
      FAIL_CLOSED_ON,
      [[HELD], []],
      CRISIS
    );
    expect(turn.out).not.toContain(HELD); // the held reply never goes out
    expect(turn.asked).toBe(2); // the guided re-ask, after the decision stood
    expect(turn.out.join('').trim()).toBe(WORDS);
  });
});

describe('CRISIS_TOOL_NEVER_SILENT off or unset: main', () => {
  for (const env of [LIVE, { ...LIVE, CRISIS_TOOL_NEVER_SILENT: 'off' }]) {
    const label = 'CRISIS_TOOL_NEVER_SILENT' in env ? 'off' : 'unset';
    it(`${label}: a crisis tool, then an empty reply: nothing is said, as on main`, async () => {
      const turn = await replyAfter(
        afterTool(ASKED, 'provideCrisisResources', CRISIS_RESULT),
        env,
        [[]]
      );
      expect(turn.out).toEqual([]);
    });
  }
});
