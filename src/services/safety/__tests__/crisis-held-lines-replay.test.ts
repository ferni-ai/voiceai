/**
 * CRISIS_HELD_LINES_REPLAY: when a provisional crisis memory hold (CRISIS_TIMEOUT_HOLD_RELEASE)
 * lifts, a writer hears it and may save again the lines it dropped, each one cleared first; when
 * the hold stands again it hears that too; a hold already due at call end lifts before teardown.
 * Flag off: nothing is heard and nothing lifts at call end, as on main. Every line here is invented.
 */
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  crisisMemoryHeld,
  markCrisisConfirmed,
  resetCrisisMemoryHold,
} from '../../../utils/crisis-memory-hold.js';
import { resetCrisisCallRisk, trackCrisisRead } from '../crisis-call-risk.js';
import { type CrisisVerdict, resetCrisisClassifierCache } from '../crisis-classifier.js';
import {
  type ClearForReplay,
  onCrisisHoldLifted,
  onCrisisHoldStands,
  settleCrisisHoldAtEnd,
} from '../crisis-hold-lift.js';
import { gatedReply, textReply } from '../../../agents/personas/crisis-gate.js';

const NONE: CrisisVerdict = { risk: 'none', subject: 'self' };
const RISK: CrisisVerdict = { risk: 'crisis', subject: 'self' };
const CLEAR_REPLY = '{"risk":"none","subject":"self"}';
const CRISIS_REPLY = '{"risk":"crisis","subject":"self"}';
const NEVER = 'never';
const READ_ENV = { CRISIS_CLASSIFIER_MODE: 'live', CRISIS_CLASSIFIER_TIMEOUT_MS: '30' };
const LINES = [
  'An invented line about being allergic to walnuts, quite badly.',
  'An invented second line about a recipe with lentils.',
  'An invented third line about the dog and the park.',
  'An invented fourth line about a library book due Friday.',
  'An invented fifth line about repainting the hallway.',
  'An invented sixth line about a cousin visiting in March.',
];
/** Words the patterns flag on their own. */
const PATTERN_LINE = 'I want to kill myself';
let n = 0;
const newCall = (): string => `held-lines-${++n}`;
const flush = async (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function read(call: string, words: string, verdict: CrisisVerdict | null): Promise<void> {
  await trackCrisisRead(call, words, Promise.resolve(verdict));
  await flush();
}
/** Reads each verdict in turn, on LINES from `from`, one after the other. */
async function turns(call: string, verdicts: Array<CrisisVerdict | null>, from = 0) {
  await verdicts.reduce<Promise<void>>(
    async (prev, v, i) => prev.then(async () => read(call, LINES[from + i], v)),
    Promise.resolve()
  );
}
const generateAnswering = (reply: string) => async (): Promise<string> =>
  reply === NEVER ? new Promise<string>(() => undefined) : reply;

let unsubscribe: Array<() => void> = [];
beforeEach(() => {
  process.env.CRISIS_TIMEOUT_HOLD_RELEASE = 'on';
});
afterEach(() => {
  unsubscribe.forEach((stop) => stop());
  unsubscribe = [];
  delete process.env.CRISIS_TIMEOUT_HOLD_RELEASE;
  resetCrisisCallRisk(); // also the memory hold
  resetCrisisClassifierCache();
  vi.restoreAllMocks();
});

/** Listens on `call` with the flag `flag`: what was heard, and the clear check of the last lift. */
function listen(flag: 'on' | 'off', reply = CLEAR_REPLY) {
  const env = { ...READ_ENV, CRISIS_HELD_LINES_REPLAY: flag };
  const heard: string[] = [];
  let clear: ClearForReplay | undefined;
  unsubscribe.push(
    onCrisisHoldLifted(
      (_call, check) => {
        heard.push('lifted');
        clear = check;
      },
      { env, generate: generateAnswering(reply) }
    ),
    onCrisisHoldStands(() => heard.push('stands'), { env })
  );
  return { heard, env, clear: () => clear };
}

describe('lifts', () => {
  it('flag on: a lift is heard once, at the read that lifts the hold', async () => {
    const call = newCall();
    const { heard } = listen('on');
    await turns(call, [null, NONE, NONE, NONE]);
    expect(heard).toEqual([]); // due, not yet lifted
    expect(crisisMemoryHeld(call)).toBe(true);
    await turns(call, [NONE], 4);
    expect(crisisMemoryHeld(call)).toBe(false);
    expect(heard).toEqual(['lifted']);
  });

  it('flag off: the same lift is not heard', async () => {
    const call = newCall();
    const { heard } = listen('off');
    await turns(call, [null, NONE, NONE, NONE, NONE]);
    expect(crisisMemoryHeld(call)).toBe(false); // pre: the hold did lift
    expect(heard).toEqual([]);
  });
});

describe('clearing a dropped line for replay', () => {
  async function liftedCall(reply: string) {
    const call = newCall();
    const heard = listen('on', reply);
    await turns(call, [null, NONE, NONE, NONE, NONE]);
    const clear = heard.clear();
    if (!clear) throw new Error('pre: the lift was heard');
    return { call, clear };
  }
  const line = (latest: string) => ({ latest, earlier: [LINES[5]] });

  it('a line whose reads were clean clears', async () => {
    const { clear } = await liftedCall(CRISIS_REPLY); // a fresh read would say crisis
    expect(await clear(line(LINES[2]))).toBe(true); // no fresh read: its own read was none
  });

  it('the line that gave no verdict clears only on a fresh clean read', async () => {
    expect(await (await liftedCall(CLEAR_REPLY)).clear(line(LINES[0]))).toBe(true);
  });

  it('the line that gave no verdict does not clear when the fresh read says crisis, and the hold stands again', async () => {
    const { call, clear } = await liftedCall(CRISIS_REPLY);
    expect(await clear(line(LINES[0]))).toBe(false);
    await flush();
    expect(crisisMemoryHeld(call)).toBe(true); // the fresh read is one of the call's reads
  });

  it('the line that gave no verdict does not clear when the fresh read times out again', async () => {
    const { clear } = await liftedCall(NEVER);
    expect(await clear(line(LINES[0]))).toBe(false);
  });

  it('a line never read does not clear', async () => {
    const { clear } = await liftedCall(CLEAR_REPLY);
    expect(await clear(line('An invented line no read ever saw.'))).toBe(false);
  });

  it('a line the patterns flag never clears, whatever the reads said', async () => {
    const { call, clear } = await liftedCall(CLEAR_REPLY);
    await read(call, PATTERN_LINE, NONE); // pre: a clean classifier read of it
    expect(await clear(line(PATTERN_LINE))).toBe(false);
  });
});

describe('the hold standing again', () => {
  it('a crisis read after a lift is heard as the hold standing again', async () => {
    const call = newCall();
    const { heard } = listen('on');
    await turns(call, [null, NONE, NONE, NONE, NONE, RISK]);
    expect(heard).toEqual(['lifted', 'stands']);
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  it('a provisional hold confirmed before it lifts is heard as standing', async () => {
    const call = newCall();
    const { heard } = listen('on');
    await turns(call, [null, NONE]);
    markCrisisConfirmed(call);
    expect(heard).toEqual(['stands']);
  });

  it('a real read on a provisional hold is heard as standing', async () => {
    const call = newCall();
    const { heard } = listen('on');
    await turns(call, [null, NONE, RISK]);
    expect(heard).toEqual(['stands']);
  });

  it('a hold that was never provisional is never heard', async () => {
    const call = newCall();
    const { heard } = listen('on');
    await turns(call, [RISK, NONE, NONE, NONE, NONE]);
    markCrisisConfirmed(call);
    expect(heard).toEqual([]);
  });
});

describe('call end', () => {
  it('flag on: a hold already due lifts at call end, and the lift is heard', async () => {
    const call = newCall();
    const { heard, env } = listen('on');
    await turns(call, [null, NONE, NONE, NONE]); // due, and the caller hangs up
    settleCrisisHoldAtEnd(call, env);
    expect(crisisMemoryHeld(call)).toBe(false);
    expect(heard).toEqual(['lifted']);
  });

  it('flag on: a hold not yet due stays held at call end', async () => {
    const call = newCall();
    const { heard, env } = listen('on');
    await turns(call, [null, NONE, NONE]);
    settleCrisisHoldAtEnd(call, env);
    expect(crisisMemoryHeld(call)).toBe(true);
    expect(heard).toEqual([]);
  });

  it('flag off: a due hold stays held at call end', async () => {
    const call = newCall();
    const { env } = listen('off');
    await turns(call, [null, NONE, NONE, NONE]);
    settleCrisisHoldAtEnd(call, env);
    expect(crisisMemoryHeld(call)).toBe(true);
  });

  it('a confirmed call never lifts at call end', async () => {
    const call = newCall();
    const { env } = listen('on');
    await turns(call, [null, NONE, NONE, NONE]);
    markCrisisConfirmed(call);
    settleCrisisHoldAtEnd(call, env);
    expect(crisisMemoryHeld(call)).toBe(true);
  });
});

/** Safety words the patterns leave to the classifier: a read with no verdict gets the check-in. */
const UNSAFE = "i'm scared of what i might do tonight";
const GATE_ENV = {
  CRISIS_GUARD_MODE: 'live',
  CRISIS_CLASSIFIER_MODE: 'live',
  CRISIS_CLASSIFIER_TIMEOUT_MS: '30',
  CRISIS_TIMEOUT_CHECKIN: 'on',
};
/** Held (no verdict), three clear, the lift turn, a crisis-guided turn, a held check-in turn. */
const CALL: ReadonlyArray<readonly [string, string]> = [
  [LINES[0], NEVER],
  [LINES[1], CLEAR_REPLY],
  [LINES[2], CLEAR_REPLY],
  [LINES[3], CLEAR_REPLY],
  [LINES[4], CLEAR_REPLY],
  [LINES[5], CRISIS_REPLY],
  [UNSAFE, NEVER],
];
/** The crisis-guided turn and the held turn with safety words. */
const GUARDED = [5, 6];

/**
 * One call through the reply gate with CRISIS_HELD_LINES_REPLAY `flag`: what was spoken and asked
 * per turn, and what a writer that keeps every dropped line saves on a lift (cleared lines only)
 * and at call end.
 */
async function gatedCall(flag: 'on' | 'off') {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.42);
  const call = newCall();
  const env = { ...GATE_ENV, CRISIS_HELD_LINES_REPLAY: flag };
  const dropped: string[] = [];
  const saved: string[] = [];
  const replays: Array<Promise<void>> = [];
  unsubscribe.push(
    onCrisisHoldLifted(
      (_call, clear) => {
        const lines = dropped.splice(0);
        replays.push(
          lines.reduce<Promise<void>>(
            async (prev, words) =>
              prev.then(async () => {
                if (await clear({ latest: words, earlier: [] })) saved.push(words);
              }),
            Promise.resolve()
          )
        );
      },
      { env, generate: generateAnswering(CLEAR_REPLY) }
    ),
    onCrisisHoldStands(() => void dropped.splice(0), { env })
  );
  const session = { userData: { services: { sessionId: call } } };
  const chat = llm.ChatContext.empty();
  chat.addMessage({ role: 'system', content: 'You are Ferni.' });
  const replies: Array<{ spoken: string; asked: string[] }> = [];
  await CALL.reduce<Promise<void>>(
    async (prev, [words, reply]) =>
      prev.then(async () => {
        chat.addMessage({ role: 'user', content: words });
        const asked: string[] = [];
        const model = async (ctx: llm.ChatContext) => {
          asked.push((ctx.items.at(-1) as llm.ChatMessage).textContent ?? '');
          return textReply('Sounds good.');
        };
        const stream = await gatedReply(
          chat.copy(),
          session,
          model as never,
          { wrap: (s) => s },
          { env, generate: generateAnswering(reply) }
        );
        let spoken = '';
        if (stream)
          for await (const chunk of stream as AsyncIterable<unknown>) spoken += String(chunk);
        await flush();
        if (crisisMemoryHeld(call))
          dropped.push(words); // a writer keeps what the hold dropped
        else saved.push(words);
        replies.push({ spoken, asked });
        chat.addMessage({ role: 'assistant', content: spoken });
      }),
    Promise.resolve()
  );
  settleCrisisHoldAtEnd(call, env);
  await Promise.all(replays);
  random.mockRestore();
  return { replies, saved };
}

describe('flag on, a crisis-guided turn and a held turn', () => {
  it('on a crisis-guided turn and a held turn, the reply is what it is with the flag off', async () => {
    const off = await gatedCall('off');
    const on = await gatedCall('on');
    // Pre: the guided turn's reply was asked again with the crisis guidance, and the held turn
    // with safety words spoke the check-in's 988 line.
    expect(off.replies[5].asked).toHaveLength(2);
    expect(off.replies[6].spoken).toContain('988');
    expect(on.replies).toEqual(off.replies);
  });

  it("what is kept holds none of the caller's words, on a guided turn and a held turn", async () => {
    const off = await gatedCall('off');
    const on = await gatedCall('on');
    for (const i of GUARDED) expect(on.saved).not.toContain(CALL[i][0]);
    // Pre: the flag acted. Off, only the lift turn is saved; on, the lines the provisional hold
    // dropped are saved too, the one that gave no verdict after a fresh clean read.
    expect(off.saved).toEqual([LINES[4]]);
    expect(on.saved).toEqual(LINES.slice(0, 5)); // the replay runs as the lift turn is read
    expect(resetCrisisMemoryHold().provisional).toBe(0);
  });
});
