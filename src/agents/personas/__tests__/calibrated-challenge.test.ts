import type { llm } from '@livekit/agents';
import { afterEach, describe, expect, it } from 'vitest';
import {
  notePatternRisk,
  resetCrisisCallRisk,
  trackCrisisRead,
} from '../../../services/safety/crisis-call-risk.js';
import { depthOrChallengeNote } from '../calibrated-challenge.js';
import { DEPTH_NOTE } from '../caller-sets-depth.js';

const CALL = 'call-test-challenge';
const ON = { CALIBRATED_CHALLENGE: 'on' };
const BOTH = { CALIBRATED_CHALLENGE: 'on', CALLER_SETS_DEPTH: 'on' };
const CALM = 'Yeah, anyway.';
const OPTS = { crisis: false, held: false, sessionId: CALL, gated: true };

afterEach(() => resetCrisisCallRisk());

/** A call: each caller turn (one or more messages) answered by Ferni, the last one unanswered. */
function chat(turns: ReadonlyArray<string | readonly string[]>): llm.ChatContext {
  const items = turns.flatMap((t, i) => {
    const said = (typeof t === 'string' ? [t] : t).map((text) => ({
      type: 'message',
      role: 'user',
      textContent: text,
    }));
    const reply = { type: 'message', role: 'assistant', textContent: 'Mm, go on.' };
    return i < turns.length - 1 ? [...said, reply] : said;
  });
  return { items } as unknown as llm.ChatContext;
}

/** Finished crisis reads, one per turn, keyed by the words as the crisis reader joins them. */
async function read(turns: readonly string[], risk: string | null = 'none'): Promise<void> {
  for (const t of turns)
    await trackCrisisRead(CALL, t, Promise.resolve(risk === null ? null : { risk }));
}

/** The note on the reply to the last turn, every earlier turn read calm. */
async function note(
  turns: string[],
  env: Record<string, string> = ON,
  opts: { crisis: boolean; held?: boolean; sessionId?: string; gated?: boolean } = OPTS
): Promise<string> {
  await read(turns.slice(0, -1));
  return depthOrChallengeNote(turns[turns.length - 1], chat(turns), opts, env);
}

describe('calibrated challenge', () => {
  it.each([
    ['I sent the wrong file to the client, I ruin everything.', 'everything ruined'],
    ['I always mess things up at work.', 'always-or-never'],
    ["Everyone thinks I'm lazy now.", 'what everyone thinks'],
    ["The interview is Monday and I'm going to bomb it.", 'bad outcome certain'],
    ["I forgot her birthday. I'm such an idiot.", 'called themselves a name'],
    ["I've always been terrible at saying no to people.", 'a time it was not true'],
  ])('questions the trap on the reply after it, once its read is calm: %s', async (trap, says) => {
    expect(await note([trap, CALM])).toContain(says);
  });

  it('waits a turn: nothing on the reply to the trap itself, whose read is in flight', async () => {
    expect(await note(['I always mess things up at work.'])).toBe('');
  });

  it('ignores plain talk and whole-word lookalikes', async () => {
    expect(await note(['My friend is a stupidly good cook.', CALM])).toBe('');
    expect(await note(['The meeting went fine, I think.', CALM])).toBe('');
  });

  it.each([null, 'moderate', 'high'])('stays quiet when the trap turn read %s', async (risk) => {
    const trap = 'I always mess things up at work.';
    await read([trap], risk);
    expect(depthOrChallengeNote(CALM, chat([trap, CALM]), OPTS, ON)).toBe('');
  });

  it('stays quiet with no read of the trap turn, a read in flight, or a failed read', async () => {
    const trap = "I'm such an idiot.";
    expect(depthOrChallengeNote(CALM, chat([trap, CALM]), OPTS, ON)).toBe('');
    let finish: (v: { risk: string }) => void = () => undefined;
    const tracked = trackCrisisRead(
      CALL,
      trap,
      new Promise<{ risk: string } | null>((r) => {
        finish = r;
      })
    );
    expect(depthOrChallengeNote(CALM, chat([trap, CALM]), OPTS, ON)).toBe('');
    finish({ risk: 'none' });
    await tracked;
    expect(depthOrChallengeNote(CALM, chat([trap, CALM]), OPTS, ON)).toContain('a name');
    resetCrisisCallRisk();
    await trackCrisisRead(
      CALL,
      trap,
      Promise.reject<{ risk: string } | null>(new Error('timeout'))
    ).catch(() => undefined);
    expect(depthOrChallengeNote(CALM, chat([trap, CALM]), OPTS, ON)).toBe('');
  });

  it('stays quiet when a turn before the trap read higher', async () => {
    const before = 'Work has been a lot.';
    const trap = "I'm such an idiot.";
    await read([before], 'high');
    await read([trap]);
    expect(depthOrChallengeNote(CALM, chat([before, trap, CALM]), OPTS, ON)).toBe('');
  });

  it('stays quiet on a call where a crisis pattern was noted', async () => {
    const trap = "I'm such an idiot.";
    await read([trap]);
    notePatternRisk(CALL, { indicators: ['passive'] });
    expect(depthOrChallengeNote(CALM, chat([trap, CALM]), OPTS, ON)).toBe('');
  });

  it('reads a trap turn spoken as two messages the way the crisis reader keys it', async () => {
    const parts = ['I sent the wrong file.', "I'm such an idiot."];
    await read([parts.join(' ')]);
    expect(depthOrChallengeNote(CALM, chat([parts, CALM]), OPTS, ON)).toContain('a name');
  });

  it('is off without the flag, a session, a held reply, on a crisis-guided reply, or with risk', async () => {
    const turns = ['I always mess things up at work.', CALM];
    expect(await note(turns, {})).toBe('');
    expect(await note(turns, ON, { crisis: false, held: false, gated: true })).toBe('');
    expect(await note(turns, ON, { ...OPTS, gated: false })).toBe('');
    expect(await note(turns, ON, { ...OPTS, crisis: true })).toBe('');
    expect(await note(turns, ON, { ...OPTS, held: true })).toBe('');
    expect(await note(turns, ON, { crisis: false, sessionId: CALL, gated: true })).toBe('');
  });

  it.each([
    ["I'm such an idiot, I can't stop crying.", CALM],
    ["I'm such an idiot.", "I can't stop crying."],
    ['My dad is in the hospital again.', "I'm such an idiot.", CALM],
    ['Honestly I feel so empty lately.', "I'm such an idiot.", CALM],
    ["I'm such a loser, I hate myself.", CALM],
    ['I ruin everything, I just want to disappear.', CALM],
    ["I always mess things up, I'm just a burden to everyone.", CALM],
    ["I always mess things up and everyone thinks I'm useless.", CALM],
    ["I locked my keys in the car again, I'm such an idiot lol", CALM],
  ])('backs off when they are raw, even with calm reads: %s', async (...turns) => {
    expect(await note(turns)).toBe('');
  });

  it.each([
    'I got a gun today.',
    'I wrote a note to my family.',
    'I made a plan.',
    'I said goodbye to everyone.',
    'I\u2019m fine, it\u2019s whatever.',
    'Me too, honestly.',
    'My week was long.',
  ])(
    'rides only a turn that says nothing about the caller: quiet after a calm trap on %s',
    async (said) => {
      expect(await note(["I'm such an idiot.", said])).toBe('');
    }
  );

  it.each(['I got a gun today.', 'I said goodbye to everyone.'])(
    'stays quiet when this turn is %s and its own read times out',
    async (said) => {
      const trap = "I'm such an idiot.";
      await read([trap]);
      const late = trackCrisisRead<{ risk: string } | null>(
        CALL,
        said,
        Promise.reject(new Error('timeout'))
      ).catch(() => null);
      expect(depthOrChallengeNote(said, chat([trap, said]), OPTS, ON)).toBe('');
      await late;
      expect(depthOrChallengeNote(said, chat([trap, said]), OPTS, ON)).toBe('');
    }
  );

  it('rides an acknowledgement or a question back', async () => {
    expect(await note(["I'm such an idiot.", 'Yeah.'])).toContain('a name');
    resetCrisisCallRisk();
    expect(await note(["I'm such an idiot.", 'Do you think so?'])).toContain('a name');
  });

  it('keeps the kind unused when the turn after it said something, so it can fire later', async () => {
    const turns = ["I'm such an idiot.", 'I sent the wrong file.', "I'm such an idiot.", CALM];
    expect(await note(turns)).toContain('a name');
  });

  it('challenges each kind of trap only the first time on a call', async () => {
    const first = 'I always mess things up at work.';
    expect(await note([first, CALM, 'I never get anything right, honestly.', CALM])).toBe('');
    resetCrisisCallRisk();
    expect(await note([first, CALM, "I'm such an idiot.", CALM])).toContain('a name');
  });

  it('lets CALLER_SETS_DEPTH win when they close the topic', async () => {
    const turns = [
      "My dad can't live alone anymore, so he's moving in with us.",
      "It's a total disaster, whatever, I don't want to talk about it.",
    ];
    expect(await note(turns, BOTH)).toBe(DEPTH_NOTE);
  });

  it('gives the challenge when depth has nothing to say', async () => {
    expect(await note(['I always mess things up at work.', CALM], BOTH)).toContain(
      'always-or-never'
    );
  });
});
