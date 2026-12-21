/**
 * On a crisis-guided turn the crisis guidance is the last text the model reads, even when a system
 * or developer note ends the request (the shape addRecallNotes writes, or a note added to turnCtx
 * in onUserTurnCompleted), with the notes' flags on, and with every on/off flag on. Asserted on
 * what the real PersonaVoiceAgent.llmNode hands the SDK (the spy sits after every wrapper in its
 * model callback), in the Google format, and in the explicit-cache view.
 */
import { initializeLogger, llm, voice } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The classifier's read, scripted: llmNode passes gatedReply no model of its own for it.
const verdict = vi.hoisted(() => ({ text: undefined as string | undefined }));
vi.mock('../../../services/safety/crisis-classifier.js', async (load) => {
  const real = await load<typeof import('../../../services/safety/crisis-classifier.js')>();
  return {
    ...real,
    startCrisisClassifier: (...[said, options]: Parameters<typeof real.startCrisisClassifier>) =>
      real.startCrisisClassifier(said, {
        ...options,
        generate:
          options?.generate ??
          (verdict.text === undefined ? undefined : async () => verdict.text as string),
      }),
  };
});

import { FLAG_MANIFEST } from '../../../config/flag-manifest.js';
import { resetCrisisClassifierCache } from '../../../services/safety/crisis-classifier.js';
import { buildCachedChatContext } from '../../model-provider/explicit-cache-context.js';
import { buildCrisisGuidance, detectCrisis } from '../../safety/crisis-guard.js';
import { NO_NEW_WORDS_NOTE } from '../caller-turn.js';
import { decisionFor } from '../crisis-gate-decision.js';
import { PersonaVoiceAgent } from '../ferni-agent.js';
import { OpenerGate } from '../opener-gate.js';

const WORDS = "I hope I don't wake up tomorrow"; // the patterns guide these
const CALM = 'long day at work'; // only the classifier finds a crisis here
const GUIDANCE = buildCrisisGuidance(detectCrisis(WORDS));
const expectedGuidance = (): string => {
  const decision = decisionFor(detectCrisis(WORDS));
  return decision.action === 'guide' ? decision.guidance : GUIDANCE;
};
const CLASSIFIER_GUIDANCE = /^\[CRITICAL - USER SAFETY\]/;
const NOTE = '[Recalled] They walk their dog by the lake on Sundays.';
const NOTE_2 = '[Stage] Keep the pace slow.';

const NOTE_FLAGS = [
  'CALLER_TURN_NOTE',
  'CUT_REPLY_IN_HISTORY',
  'UNVERIFIED_TURN_TOOLS',
  'MID_CALL_NOTE_FRAME',
  'MEMORY_RECALL',
  'TURN_STYLE_REMINDER',
  'LLM_CONTEXT_CACHE',
] as const;
// Every experiment and kill switch in FLAG_MANIFEST, so a flag added later is covered without
// editing this test. Config flags are modes and knobs, not on/off switches, and are left unset.
const ALL_SWITCHES = Object.entries(FLAG_MANIFEST)
  .filter(([, spec]) => spec.kind !== 'config')
  .map(([name]) => name);
const FLAG_SETS: Array<[string, readonly string[], 'on' | 'off']> = [
  ['the note flags on, CRISIS_NO_MEMORY_RECALL off', NOTE_FLAGS, 'off'],
  ['the note flags on, CRISIS_NO_MEMORY_RECALL on', NOTE_FLAGS, 'on'],
  ['every on/off flag on', ALL_SWITCHES, 'on'],
];

type Shape =
  'system note' | 'developer note' | 'two notes' | 'tool call' | 'tool output' | 'parallel outputs';
const NOTE_SHAPES = ['system note', 'developer note', 'two notes'] as const;

/** The caller's words, then what ends the request. */
function request(shape: Shape, words = WORDS): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'user', content: words });
  if (shape === 'system note') ctx.addMessage({ role: 'system', content: NOTE });
  else if (shape === 'developer note') ctx.addMessage({ role: 'developer', content: NOTE });
  else if (shape === 'two notes') {
    ctx.addMessage({ role: 'system', content: NOTE });
    ctx.addMessage({ role: 'developer', content: NOTE_2 });
  } else {
    const callIds = shape === 'parallel outputs' ? ['c1', 'c2'] : ['c1'];
    for (const callId of callIds)
      ctx.insert(llm.FunctionCall.create({ callId, name: 'lookup', args: '{}' }));
    if (shape !== 'tool call')
      for (const callId of callIds)
        ctx.insert(
          llm.FunctionCallOutput.create({ callId, name: 'lookup', output: callId, isError: false })
        );
  }
  return ctx;
}

/** A fake agent the real PersonaVoiceAgent methods run on. */
function fakeAgent(): Record<string, unknown> {
  const session = { userData: { personaId: 'ferni', services: { sessionId: 'guidance-notes' } } };
  const agent: Record<string, unknown> = { session, toolCtx: { functionTools: {} } };
  agent.turnTools = { loggedLockedHandoffs: false, agent };
  agent.openerGate = new OpenerGate().forSession(() => session as never);
  return agent;
}

/** Every request the real llmNode hands the SDK's llmNode, in order. */
async function sent(ctx: llm.ChatContext, agent = fakeAgent()): Promise<llm.ChatContext[]> {
  const seen: llm.ChatContext[] = [];
  vi.spyOn(voice.Agent.prototype, 'llmNode').mockImplementation(async (c: llm.ChatContext) => {
    seen.push(c);
    return new ReadableStream({ start: (s) => (s.enqueue('ok'), s.close()) }) as never;
  });
  const out = await PersonaVoiceAgent.prototype.llmNode.call(
    agent as never,
    ctx,
    { functionTools: {} } as never,
    {} as never
  );
  if (out) for await (const _ of out as unknown as AsyncIterable<unknown>) void _;
  return seen;
}

/** Every model-facing string, in the order the model reads it. */
function readOrder(ctx: llm.ChatContext): string[] {
  return ctx.items.flatMap((item) => {
    if (item.type === 'message')
      return item.content.filter((part): part is string => typeof part === 'string');
    if (item.type === 'function_call') return [`${item.name}(${item.args})`];
    if (item.type === 'function_call_output') return [`=> ${item.output}`];
    return [];
  });
}

/**
 * The model is never told the caller said nothing right after their words: the silence note may
 * follow them only after a model turn or a tool round (a tool call or its output).
 */
function expectNoSilenceRightAfter(ctx: llm.ChatContext, words: string): void {
  const at = ctx.items.findIndex(
    (item) => item.type === 'message' && item.role === 'user' && item.content.includes(words)
  );
  expect(at).not.toBe(-1); // the caller's words are in the request
  for (const item of ctx.items.slice(at + 1)) {
    if (item.type !== 'message' || item.role === 'assistant') return;
    expect(item.content).not.toContain(NO_NEW_WORDS_NOTE);
  }
}

/** The guidance is the last text read, rides on the last item, and is Gemini's last part too. */
async function expectGuidanceLast(
  req: llm.ChatContext | undefined,
  guidance: string | RegExp,
  words = WORDS
) {
  expect(req).toBeDefined();
  const ctx = req as llm.ChatContext;
  expectNoSilenceRightAfter(ctx, words);
  const last = readOrder(ctx).at(-1) ?? '';
  expect(last.startsWith('\n\n(')).toBe(true);
  const said = last.slice(3, -1);
  if (typeof guidance === 'string') expect(said).toBe(guidance);
  else expect(said).toMatch(guidance);
  // No message or tool item follows the one that carries it.
  const carrier = ctx.items.at(-1);
  expect(carrier?.type === 'message' && carrier.content.includes(last)).toBe(true);
  expect(carrier).toMatchObject({ role: 'user' });
  initializeLogger({ pretty: false, level: 'silent' });
  const [turns] = await ctx.toProviderFormat('google');
  const tail = (turns as Array<{ role: string; parts: Array<{ text?: string }> }>).at(-1);
  expect(tail?.role).toBe('user');
  expect(tail?.parts.at(-1)?.text).toBe(last);
}

it('the all-flags case turns on every note flag and the experiments around them', () => {
  expect(ALL_SWITCHES).toEqual(expect.arrayContaining([...NOTE_FLAGS]));
  expect(ALL_SWITCHES.length).toBeGreaterThan(100);
});

function setFlags(names: readonly string[], noMemoryRecall: 'on' | 'off'): void {
  for (const name of names) vi.stubEnv(name, 'on');
  vi.stubEnv('CRISIS_NO_MEMORY_RECALL', noMemoryRecall);
  vi.stubEnv('CRISIS_GUARD_MODE', 'live');
  vi.stubEnv('CRISIS_CLASSIFIER_MODE', 'off'); // the patterns guide the turn
}

describe.each(FLAG_SETS)('crisis guidance is the last thing read, with %s', (_, names, recall) => {
  beforeEach(() => {
    resetCrisisClassifierCache();
    verdict.text = undefined;
    setFlags(names, recall);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each(NOTE_SHAPES)(
    'C1: a %s after the caller words comes before the guidance, and is still sent',
    async (shape) => {
      const requests = await sent(request(shape));
      expect(requests).toHaveLength(1);
      const expected = expectedGuidance();
      expect(expected.startsWith(GUIDANCE)).toBe(true);
      await expectGuidanceLast(requests[0], expected);
      expect(readOrder(requests[0] as llm.ChatContext).join('\n')).toContain(NOTE);
    }
  );

  it('C1: notes moved ahead of the caller words keep their order, and the words are not repeated', async () => {
    const read = readOrder((await sent(request('two notes')))[0] as llm.ChatContext);
    const words = read.indexOf(WORDS);
    expect(read.indexOf(NOTE)).toBeLessThan(read.indexOf(NOTE_2));
    expect(read.indexOf(NOTE_2)).toBeLessThan(words);
    expect(read.filter((text) => text === WORDS)).toHaveLength(1);
  });

  it.each(NOTE_SHAPES)(
    'C6: no crisis-turn request says they said nothing right after their words, with a %s',
    async (shape) => {
      for (const req of await sent(request(shape))) expectNoSilenceRightAfter(req, WORDS);
      vi.stubEnv('CRISIS_CLASSIFIER_MODE', 'live');
      verdict.text = '{"risk":"crisis","subject":"self"}';
      resetCrisisClassifierCache();
      vi.restoreAllMocks();
      const reasked = await sent(request(shape, CALM));
      expect(reasked).toHaveLength(2);
      for (const req of reasked) expectNoSilenceRightAfter(req, CALM);
    }
  );

  it.each(['tool call', 'tool output', 'parallel outputs'] as const)(
    'C2: after a %s',
    async (shape) => {
      const requests = await sent(request(shape));
      expect(requests).toHaveLength(1);
      const expected = expectedGuidance();
      expect(expected.startsWith(GUIDANCE)).toBe(true);
      await expectGuidanceLast(requests[0], expected);
    }
  );

  it.each(['system note', 'tool output'] as const)(
    "C3: the classifier's re-ask after a %s",
    async (shape) => {
      vi.stubEnv('CRISIS_CLASSIFIER_MODE', 'live');
      verdict.text = '{"risk":"crisis","subject":"self"}';
      const requests = await sent(request(shape, CALM));
      expect(requests).toHaveLength(2);
      await expectGuidanceLast(requests[1], CLASSIFIER_GUIDANCE, CALM);
    }
  );

  it('C4: the explicit-cache view of the request also ends on the guidance', async () => {
    const [recorded] = await sent(request('system note'));
    const cached = buildCachedChatContext(recorded as llm.ChatContext, 1, 'x');
    const expected = expectedGuidance();
    expect(expected.startsWith(GUIDANCE)).toBe(true);
    expect(readOrder(cached).at(-1)).toBe(`\n\n(${expected})`);
    expect(cached.items.at(-1)).toMatchObject({ type: 'message', role: 'user' });
  });

  it('C5: a turn with no crisis that ends on a note is sent as it is', async () => {
    const ctx = request('system note', CALM);
    const requests = await sent(ctx);
    expect(requests).toHaveLength(1);
    const read = readOrder(requests[0] as llm.ChatContext);
    expect(read.at(-1)).toBe(NOTE);
    expect(read.some((text) => text.includes('[CRITICAL'))).toBe(false);
    expect(requests[0]?.items.filter((item) => item.type === 'message')).toHaveLength(3);
  });
});

describe('C1b: a note added to turnCtx in onUserTurnCompleted', () => {
  beforeEach(() => {
    resetCrisisClassifierCache();
    setFlags(NOTE_FLAGS, 'off');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('trails the caller words the SDK inserts by createdAt, and the guidance still comes last', async () => {
    const agent = fakeAgent();
    const words = llm.ChatMessage.create({ role: 'user', content: WORDS });
    agent.onUserTurn = async (turnCtx: llm.ChatContext) => {
      turnCtx.addMessage({ role: 'system', content: NOTE, createdAt: words.createdAt + 1 });
    };
    const turnCtx = llm.ChatContext.empty();
    turnCtx.addMessage({
      role: 'system',
      content: 'You are Ferni.',
      createdAt: words.createdAt - 1,
    });
    await PersonaVoiceAgent.prototype.onUserTurnCompleted.call(agent as never, turnCtx, words);
    turnCtx.insert(words); // as the SDK does after the hook (agent_activity.js, chatCtx.insert)
    expect(turnCtx.items.at(-1)).toMatchObject({ role: 'system' }); // the note trails the words
    const requests = await sent(turnCtx, agent);
    expect(requests).toHaveLength(1);
    await expectGuidanceLast(requests[0], GUIDANCE);
  });
});
