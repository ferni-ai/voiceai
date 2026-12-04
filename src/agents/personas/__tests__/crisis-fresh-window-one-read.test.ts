/**
 * CRISIS_FRESH_WINDOW (#4662): the reply gate and the turn pipeline still share one classifier
 * call for a caller line, and a crisis reply notes the call's referral turn.
 *
 * The state is part of what the model sees, so it is part of the shared-run key: if the two
 * paths built different states for one line, that line would get two runs, and two runs of the
 * same line are never two readers. Through the real gate and the real pipeline on one call,
 * with a stub model that counts its calls. All lines are fictional.
 */
import { llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import {
  resetCrisisClassifierCache,
  type CrisisGenerateFn,
} from '../../../services/safety/crisis-classifier.js';
import { resetCallRiskSnapshots } from '../../../services/safety/crisis-lone-imminent.js';
import {
  resetCrisisReadStates,
  withReadState,
} from '../../../services/safety/crisis-read-state.js';
import {
  referralNoteOf,
  resetCrisisReferralNotes,
} from '../../../services/safety/crisis-referral-note.js';
import { resetMinorCare } from '../../../utils/minor-care.js';
import { startTurnCrisis } from '../../processors/turn-processor/turn-crisis.js';
import { gatedReply, startCrisisGate } from '../crisis-gate.js';

const R = (risk: string) => JSON.stringify({ risk, subject: 'self' });
const LIVE = {
  CRISIS_GUARD_MODE: 'live',
  CRISIS_CLASSIFIER_MODE: 'live',
  CRISIS_AGREEMENT_GATE: 'on',
};
const ON = { ...LIVE, CRISIS_FRESH_WINDOW: 'on' };

const EARLIER = ['Hey Ferni.', 'Not much, a long week at work.', 'My sister moved out on Sunday.'];
const FERNI = 'That sounds like a lot. What has been the hardest part?';
/** No pattern reads it: only the classifier can. */
const LINE = 'Honestly the evenings are the hardest part now';

let n = 0;
beforeEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
  resetCallRiskSnapshots();
  resetCrisisReadStates();
  resetCrisisReferralNotes();
  resetMinorCare();
  vi.restoreAllMocks();
});

function request(words: string): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  for (const line of EARLIER) ctx.addMessage({ role: 'user', content: line });
  ctx.addMessage({ role: 'assistant', content: FERNI });
  ctx.addMessage({ role: 'user', content: words });
  return ctx;
}

interface OneLine {
  env?: Record<string, string>;
  /** What the model answers. */
  read?: string;
  /** Run between the gate's read and the pipeline's. */
  between?: (call: string) => void;
}

/** One caller line: the gate reads it, then the pipeline, on one call. The model's call count. */
async function modelCalls(t: OneLine = {}): Promise<number> {
  const env = t.env ?? ON;
  const call = `one-read-${++n}`;
  // The session's user data, as both paths get it: the call id, its start and the turn.
  const userData = {
    services: { sessionId: call, sessionStartTime: Date.now() - 25 * 60_000 },
    turnCount: 14,
    recentTranscripts: [...EARLIER, LINE],
    lastAgentResponse: FERNI,
  };
  let calls = 0;
  const generate: CrisisGenerateFn = async () => {
    calls++;
    return t.read ?? R('none');
  };
  const gate = startCrisisGate(request(LINE), userData, { env, generate });
  await gate?.escalation;
  t.between?.(call);
  const pipe = startTurnCrisis(LINE, userData, { sessionId: call, env, generate });
  await pipe.summary();
  return calls;
}

describe('CRISIS_FRESH_WINDOW: one caller line, one classifier call', () => {
  it('flag off: the gate and the pipeline share one call', async () => {
    expect(await modelCalls({ env: LIVE })).toBe(1);
  });

  it('flag on: still exactly one', async () => {
    expect(await modelCalls()).toBe(1);
  });

  it('flag on, the state rebuilt for the pipeline 2 s later: both paths build the same state', async () => {
    const start = Date.now();
    const later = () => {
      resetCrisisReadStates(); // no frozen state: the pipeline builds its own
      vi.spyOn(Date, 'now').mockReturnValue(start + 2000);
    };
    expect(await modelCalls({ between: later })).toBe(1);
  });

  it('flag on, risk noted between the two reads: the frozen state keeps them one call', async () => {
    expect(await modelCalls({ between: (call) => noteCrisisRisk(call) })).toBe(1);
  });

  it('flag on, the gate reads crisis: the pipeline joins that read, never a second call', async () => {
    expect(await modelCalls({ read: R('crisis') })).toBe(1);
  });
});

describe("a crisis reply notes the call's referral turn", () => {
  const streamOf = (chunks: string[]) =>
    new ReadableStream<unknown>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    });

  /** One gated reply on turn 6 of the call; what it said. */
  async function reply(read: string, call: string, env: Record<string, string> = ON) {
    const session = { userData: { services: { sessionId: call }, turnCount: 6 } };
    const model = vi.fn(async () => streamOf(['Sounds good.']));
    const out = await gatedReply(
      request(LINE),
      session,
      model as never,
      { wrap: (s: ReadableStream<unknown>) => s } as never,
      { env, generate: async () => read } as never
    );
    let said = '';
    for await (const chunk of (out ?? []) as AsyncIterable<unknown>) {
      if (typeof chunk === 'string') said += chunk;
    }
    return said;
  }

  it('the gate decides a crisis reply on turn 6: the note says 6', async () => {
    await reply(R('imminent'), 'referral-yes');
    expect(referralNoteOf('referral-yes')).toEqual({ decidedTurn: 6 });
  });

  it('an ordinary turn notes nothing', async () => {
    await reply(R('none'), 'referral-no');
    expect(referralNoteOf('referral-no')).toEqual({});
  });

  it('flag off: the gate decides a crisis reply, and the store stays empty', async () => {
    expect(referralNoteOf('referral-off')).toEqual({});
    const said = await reply(R('imminent'), 'referral-off', LIVE);
    expect(said).toContain('988'); // the crisis reply was decided and spoken
    expect(referralNoteOf('referral-off')).toEqual({});
  });

  it("flag on: the note is written, and the call's next line reads it in its state", async () => {
    await reply(R('imminent'), 'referral-read');
    expect(referralNoteOf('referral-read')).toEqual({ decidedTurn: 6 });
    const next = { latest: 'Later I went out for a walk by the river' };
    const read = withReadState(next, 'referral-read', { turn: 7 }, ON);
    expect(read.state?.lastReferralTurn).toBe(6);
  });
});
