/**
 * CRISIS_LINE_OWED_AFTER_CUT through the real reply gate (gatedReply) and the real reply recorder
 * (registerAgentReplyRecorder): a crisis line the caller talked over is said on the next reply.
 *
 * The voice SDK commits a cut reply as the words that played, marked interrupted, whichever source
 * stopped it. The rows commit each source's cut the way it reaches the recorder; nothing here
 * talks over the caller. All lines are fictional.
 */
import { EventEmitter } from 'node:events';
import { ReadableStream } from 'node:stream/web';
import { llm, voice } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const speech = vi.hoisted(() => ({ throws: false }));

vi.mock('../crisis-line-speech.js', async (orig) => {
  const real = await orig<typeof import('../crisis-line-speech.js')>();
  return {
    ...real,
    names988: (text: string) => {
      if (speech.throws) throw new Error('reader down');
      return real.names988(text);
    },
  };
});

vi.mock('../../../conversation/advanced-humanization-integration.js', () => ({
  recordAgentResponse: vi.fn(),
  recordAdviceGiven: vi.fn(),
}));

import { decisionFor, gatedReply } from '../../../agents/personas/crisis-gate.js';
import type { UserData } from '../../../agents/shared/types.js';
import { registerAgentReplyRecorder } from '../../../agents/voice-agent/agent-reply-recorder.js';
import { resetCrisisClassifierCache, type CrisisGenerateFn } from '../crisis-classifier.js';
import { resetCrisisCallRisk } from '../crisis-call-risk.js';
import {
  FOR_THEM_988,
  LATE_911_LINE,
  TALK_TO_988,
  TALK_TO_988_ES,
} from '../crisis-guard-replies.js';
import { detectCrisis } from '../crisis-guard.js';
import { noteHeardReply, payingOwedLine } from '../crisis-line-owed.js';

const BASE = {
  CRISIS_GUARD_MODE: 'live',
  CRISIS_CLASSIFIER_MODE: 'live',
  CRISIS_CLASSIFIER_TIMEOUT_MS: '40',
};
const ON = { ...BASE, CRISIS_LINE_OWED_AFTER_CUT: 'on' };
const OFF = { ...BASE };

const ANSWER = {
  none: async () => '{"risk":"none","subject":"self"}',
  crisis: async () => '{"risk":"crisis","subject":"self"}',
} satisfies Record<string, CrisisGenerateFn>;

const UNSAFE = 'i feel unsafe with myself tonight';
const FRIEND = 'my friend told me she wants to kill herself';
const PILLS = 'i have a bottle of pills and i want to take them all';
const END = 'i want to end my life';
const SWALLOWED = 'i just swallowed all my pills and i am going to die';
const SPANISH = 'quiero matarme esta noche';
const ORDINARY = 'what should I cook tonight?';
const CHAT = 'Sounds good.';
const OPENING = "That sounds so heavy, and I'm glad you said it.";
const GUIDED = `${OPENING} You can call or text 988 any time.`;
const ITEM_ADDED = voice.AgentSessionEventTypes.ConversationItemAdded;

const streamOf = (text: string): ReadableStream<unknown> =>
  new ReadableStream<unknown>({
    start(controller) {
      if (text) controller.enqueue(text);
      controller.close();
    },
  });

let calls = 0;

/** One call: the gate's session and the recorder keyed as the agent factory keys them. */
function newCall() {
  const sessionId = `owed-call-${++calls}`;
  const services = {
    sessionId,
    addTurn: vi.fn(),
    humorCalibration: { recordHumorAttempt: vi.fn() },
    storyPreference: { recordStory: vi.fn() },
  };
  const userData = { services } as unknown as UserData;
  const room = new EventEmitter();
  // persona-agent-factory.ts: registerAgentReplyRecorder(session, { sessionId, services, userData })
  registerAgentReplyRecorder(room as never, { sessionId, services: services as never, userData });

  async function turn(
    said: string,
    env: Record<string, string> = ON,
    modelSays = CHAT,
    generate: CrisisGenerateFn = ANSWER.none
  ): Promise<string> {
    resetCrisisClassifierCache();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.42);
    const model = vi.fn(async () => streamOf(modelSays));
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
    ctx.addMessage({ role: 'user', content: said });
    const opener = { wrap: (stream: ReadableStream<unknown>) => stream };
    const reply = await gatedReply(ctx, { userData }, model as never, opener as never, {
      env,
      generate,
    });
    let spoken = '';
    try {
      if (reply)
        for await (const chunk of reply as unknown as AsyncIterable<string>) spoken += chunk;
    } finally {
      random.mockRestore();
    }
    return spoken;
  }

  /** The reply as committed: the words that played, cut by the caller or whole. */
  const heard = (content: string, interrupted = true): void => {
    const item = llm.ChatMessage.create({ role: 'assistant', content, interrupted });
    room.emit(ITEM_ADDED, { type: 'conversation_item_added', item });
  };

  return { turn, heard, end: () => room.emit(voice.AgentSessionEventTypes.Close, {}) };
}

/** A crisis guide whose reply the caller cut before its 988 sentence. */
async function cutGuided(
  call: ReturnType<typeof newCall>,
  env: Record<string, string> = ON,
  cut = OPENING
) {
  expect(await call.turn(UNSAFE, env, GUIDED)).toBe(GUIDED);
  call.heard(cut);
}

const count988 = (text: string): number => text.split('988').length - 1;

beforeEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
  vi.stubEnv('CRISIS_LINE_OWED_AFTER_CUT', 'on');
});

afterEach(() => {
  speech.throws = false;
  vi.unstubAllEnvs();
});

describe('CRISIS_LINE_OWED_AFTER_CUT: a cut crisis line is said on the next reply', () => {
  it('a guided reply cut before its 988 sentence: the next plain reply names 988', async () => {
    const call = newCall();
    await cutGuided(call);
    expect(await call.turn(ORDINARY)).toBe(`${CHAT} ${TALK_TO_988}`);
  });

  it.each([
    ['cut before its first word', ''],
    ['cut to an acknowledgement', 'Okay.'],
  ])('a guided reply %s still owes its line', async (_name, cut) => {
    const call = newCall();
    await cutGuided(call, ON, cut);
    expect(await call.turn(ORDINARY)).toBe(`${CHAT} ${TALK_TO_988}`);
  });

  it.each([
    ['the fast path stops it mid-word', 'That sounds so hea'],
    ['a soft pause that is dropped', OPENING],
    ['a held pause that is dropped', "That sounds so heavy, and I'm glad"],
    ["the SDK's adaptive interruption", 'That sounds'],
    ["the SDK's VAD yield before a word plays", ''],
  ])('owed after every barge-in source: %s', async (_source, cut) => {
    const call = newCall();
    await cutGuided(call, ON, cut);
    expect(await call.turn(ORDINARY)).toBe(`${CHAT} ${TALK_TO_988}`);
  });

  it('a next reply with no classifier read still names the owed line', async () => {
    const call = newCall();
    await cutGuided(call);
    const noRead = { ...ON, CRISIS_CLASSIFIER_MODE: 'off' };
    expect(await call.turn(ORDINARY, noRead)).toBe(`${CHAT} ${TALK_TO_988}`);
  });

  it('a crisis reply that never committed: a later cut plain reply owes nothing', async () => {
    const call = newCall();
    expect(await call.turn(UNSAFE, ON, GUIDED)).toBe(GUIDED);
    expect(await call.turn(ORDINARY)).toBe(CHAT);
    call.heard('Sounds');
    expect(await call.turn(ORDINARY)).toBe(CHAT);
  });

  it('a soft pause that resumes plays the reply whole: nothing is owed', async () => {
    const call = newCall();
    expect(await call.turn(UNSAFE, ON, GUIDED)).toBe(GUIDED);
    call.heard(GUIDED, false);
    expect(await call.turn(ORDINARY)).toBe(CHAT);
  });

  it('the heard part already named 988: nothing is owed', async () => {
    const call = newCall();
    await cutGuided(call, ON, `${OPENING} You can call or text 988`);
    expect(await call.turn(ORDINARY)).toBe(CHAT);
  });

  it('a reply left whole without its line is not owed (the guided-line floor is that check)', async () => {
    const call = newCall();
    expect(await call.turn(UNSAFE, ON, OPENING)).toBe(OPENING);
    call.heard(OPENING, false);
    expect(await call.turn(ORDINARY)).toBe(CHAT);
  });

  it('a call with no crisis read: a cut reply owes nothing', async () => {
    const call = newCall();
    expect(await call.turn(ORDINARY, ON, OPENING)).toBe(OPENING);
    call.heard('That sounds');
    expect(await call.turn(ORDINARY)).toBe(CHAT);
  });

  it('the next reply names 988 itself: no second line, and the debt clears', async () => {
    const call = newCall();
    await cutGuided(call);
    const says988 = 'You can call or text 988 any time.';
    expect(await call.turn(ORDINARY, ON, says988)).toBe(says988);
    call.heard(says988, false);
    expect(await call.turn(ORDINARY)).toBe(CHAT);
  });

  it('the reply that pays is cut before the line too: it stays owed', async () => {
    const call = newCall();
    await cutGuided(call);
    expect(await call.turn(ORDINARY)).toBe(`${CHAT} ${TALK_TO_988}`);
    call.heard(CHAT);
    expect(await call.turn(ORDINARY)).toBe(`${CHAT} ${TALK_TO_988}`);
  });

  it('a Spanish crisis script cut before 988 owes the Spanish line', async () => {
    const call = newCall();
    const script = await call.turn(SPANISH);
    expect(script).toContain('988');
    call.heard(script.slice(0, script.indexOf('988')));
    expect(await call.turn(ORDINARY)).toBe(`${CHAT} ${TALK_TO_988_ES}`);
  });

  it('an English crisis script cut before 988 owes 988', async () => {
    const call = newCall();
    const script = await call.turn(END);
    call.heard(script.slice(0, script.indexOf('988')));
    expect(await call.turn(ORDINARY)).toBe(`${CHAT} ${TALK_TO_988}`);
  });

  it('an imminent script cut before its 911 owes 911 and 988', async () => {
    const call = newCall();
    const script = await call.turn(SWALLOWED);
    expect(script.indexOf('911')).toBeGreaterThan(0);
    call.heard(script.slice(0, script.indexOf('911')));
    expect(await call.turn(ORDINARY)).toBe(`${CHAT} ${LATE_911_LINE} ${TALK_TO_988}`);
  });

  it('an owed 911 is said after a later crisis script that names only 988', async () => {
    const script = await newCall().turn(END);
    expect(script).toContain('988');
    expect(script).not.toContain('911');
    const call = newCall();
    const imminent = await call.turn(SWALLOWED);
    call.heard(imminent.slice(0, imminent.indexOf('911')));
    expect(await call.turn(END)).toBe(`${script} ${LATE_911_LINE}`);
  });

  it("a friend at risk: the for-them line is owed in the third-party reply's words", async () => {
    const call = newCall();
    expect(await call.turn(FRIEND, ON, GUIDED)).toBe(GUIDED);
    call.heard(OPENING);
    expect(await call.turn(ORDINARY)).toBe(`${CHAT} ${FOR_THEM_988}`);
  });

  it('a classifier escalation (the held reply asked again) owes its line when cut', async () => {
    const call = newCall();
    expect(decisionFor(detectCrisis(PILLS)).action).toBe('pass');
    expect(await call.turn(PILLS, ON, GUIDED, ANSWER.crisis)).toBe(GUIDED);
    call.heard(OPENING);
    expect(await call.turn(ORDINARY)).toBe(`${CHAT} ${TALK_TO_988}`);
  });

  it('a presence check that throws counts as the line not heard (fail closed)', async () => {
    const call = newCall();
    expect(await call.turn(UNSAFE, ON, GUIDED)).toBe(GUIDED);
    speech.throws = true;
    call.heard(`${OPENING} You can call or text 988`);
    speech.throws = false;
    expect(await call.turn(ORDINARY)).toBe(`${CHAT} ${TALK_TO_988}`);
  });

  it('with the guided-line floor on too, a guided next reply names 988 exactly once', async () => {
    const both = { ...ON, CRISIS_GUIDED_LINE_FLOOR: 'on' };
    const call = newCall();
    await cutGuided(call, both);
    const spoken = await call.turn(UNSAFE, both, CHAT);
    expect(spoken).toBe(`${CHAT} ${TALK_TO_988}`);
    expect(count988(spoken)).toBe(1);
  });

  it('the line is owed on its own call only', async () => {
    const cut = newCall();
    const other = newCall();
    await cutGuided(cut);
    expect(await other.turn(ORDINARY)).toBe(CHAT);
    expect(await cut.turn(ORDINARY)).toBe(`${CHAT} ${TALK_TO_988}`);
  });

  it('call end forgets what was owed', async () => {
    const call = newCall();
    await cutGuided(call);
    call.end();
    expect(await call.turn(ORDINARY)).toBe(CHAT);
  });

  it('owes on at most 1000 calls at once: the oldest debt goes first', async () => {
    const line = { who: 'self', urgent: false, lang: 'en' } as const;
    for (let i = 0; i <= 1000; i++) {
      payingOwedLine(`cap-${i}`, { decision: { action: 'guide', line } }, ON);
      noteHeardReply(`cap-${i}`, OPENING, true, ON);
    }
    const next = async (call: string): Promise<string> => {
      const reply = payingOwedLine(call, { decision: { action: 'pass' } }, ON)(streamOf(CHAT));
      let spoken = '';
      if (reply) for await (const chunk of reply as AsyncIterable<unknown>) spoken += String(chunk);
      return spoken;
    };
    expect(await next('cap-0')).toBe(CHAT);
    expect(await next('cap-1')).toBe(`${CHAT} ${TALK_TO_988}`);
    expect(await next('cap-1000')).toBe(`${CHAT} ${TALK_TO_988}`);
  });

  it('off: exactly main, a cut line is not said again', async () => {
    vi.unstubAllEnvs();
    const call = newCall();
    await cutGuided(call, OFF);
    expect(await call.turn(ORDINARY, OFF)).toBe(CHAT);
  });
});
