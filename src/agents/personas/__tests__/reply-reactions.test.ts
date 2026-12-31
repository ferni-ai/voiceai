/**
 * REACTION_SCORE: each reply scored by the caller's next turn, counts only. Made-up callers.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { installMoveLog, noteReply, noteTurn, startMoveLog, takeMoveLog } from '../move-log.js';
import { moveOutcomesTask, type MoveOutcomeStore } from '../move-outcomes.js';
import { affirmed, corrected, logReactions } from '../reply-reactions.js';

/** The counts a call logs with REACTION_SCORE on. */
const tallyReactions = (moveLog: Parameters<typeof logReactions>[1]) =>
  logReactions('u1', moveLog, { REACTION_SCORE: 'on' });

const ON = { REACTION_SCORE: 'on' };
afterEach(() => {
  delete process.env.REACTION_SCORE;
  delete process.env.MOVE_OUTCOMES;
});

/** A call as [caller, ferni] exchanges through the real move log. */
function call(sessionId: string, exchanges: Array<[string, string]>) {
  const session = {};
  startMoveLog(session, sessionId);
  for (const [said, reply] of exchanges) {
    noteTurn(session, said, undefined);
    noteReply(session, reply, false);
  }
  const moveLog = takeMoveLog(sessionId);
  if (!moveLog) throw new Error('no move log');
  return moveLog;
}

describe('reading the next turn', () => {
  it('hears a fit and a miss in whole words', () => {
    expect(affirmed('Exactly, that is the thing.')).toBe(true);
    expect(affirmed('Oh that makes so much sense')).toBe(true);
    expect(affirmed('I was inexactly sure')).toBe(false);
    expect(corrected("I already told you, it's Tuesday.", '')).toBe(true);
    expect(corrected('Sorry, what?', '')).toBe(true);
    expect(corrected("That's not what I said.", '')).toBe(true);
    expect(corrected('What did you think of the movie?', '')).toBe(false);
  });

  it('a "No, ..." with a different time is a miss only after Ferni gave one', () => {
    expect(corrected("No, it's two.", 'So you are up at five am.')).toBe(true);
    expect(corrected("No, it's two.", 'How was your day?')).toBe(false);
  });
});

describe('tallyReactions', () => {
  it('counts landed, missed and unscored replies', () => {
    const t = tallyReactions(
      call('s1', [
        ['I finally sent the resume to Juniper Labs.', 'Oh nice, how did it feel to hit send?'],
        ['Haha, terrifying honestly.', 'Terrifying is fair. What are you hoping they say?'],
        ['I already told you, I just want an interview.', 'Right, sorry. An interview it is.'],
        ['Exactly. Anyway, okay bye.', 'Bye, talk soon.'],
      ])
    );
    expect(t).toEqual({ scored: 3, landed: 2, missed: 1, agreedOnly: 0 });
  });

  it('an "exactly" after Ferni agreed is counted apart, a laugh still lands', () => {
    const t = tallyReactions(
      call('s2', [
        ['I think I should quit tomorrow.', "You're so right, you should."],
        ['Exactly.', 'I agree, life is short.'],
        ['Haha yes.', 'Go get them.'],
      ])
    );
    expect(t).toEqual({ scored: 2, landed: 1, missed: 0, agreedOnly: 1 });
  });

  it('a reply in two messages is one reply, and a correction of either part counts', () => {
    const session = {};
    startMoveLog(session, 's3');
    noteTurn(session, 'When is my dentist thing?', undefined);
    noteReply(session, 'It is at five am on Sunday.', false);
    noteReply(session, 'Want a reminder?', false);
    noteTurn(session, "No, it's two.", undefined);
    const t = tallyReactions(takeMoveLog('s3') ?? { entries: [] });
    expect(t).toEqual({ scored: 1, landed: 0, missed: 1, agreedOnly: 0 });
  });
});

describe('logReactions (REACTION_SCORE)', () => {
  const moveLog = () =>
    call('s4', [
      ['Hi.', 'Hey, how was the hike with Tamsin?'],
      ['Haha it was muddy.', 'Muddy is the best kind.'],
    ]);

  it('off: logs and returns nothing', () => {
    expect(logReactions('u1', moveLog(), {})).toBeNull();
  });

  it('on: counts only, no words or ids', () => {
    const t = logReactions('u1', moveLog(), ON);
    expect(t).toEqual({ scored: 1, landed: 1, missed: 0, agreedOnly: 0 });
    expect(Object.keys(t ?? {}).sort()).toEqual(['agreedOnly', 'landed', 'missed', 'scored']);
  });

  it('leaves out calls with no real account', () => {
    for (const uid of ['ephemeral:abc', 'anon:abc', 'onbehalf:abc', ''])
      expect(logReactions(uid, moveLog(), ON)).toBeNull();
  });
});

describe('wiring', () => {
  it('REACTION_SCORE alone starts the move log', () => {
    process.env.REACTION_SCORE = 'on';
    const session = {};
    installMoveLog(session, 's5', { on: vi.fn() }, []);
    noteTurn(session, 'Hello there.', undefined);
    noteReply(session, 'Hey you.', false);
    noteTurn(session, 'Haha hi.', undefined);
    expect(takeMoveLog('s5')?.entries).toHaveLength(2);
  });

  it('with REACTION_SCORE on and MOVE_OUTCOMES off, the after-call task saves no record', async () => {
    process.env.REACTION_SCORE = 'on';
    const session = {};
    startMoveLog(session, 's7');
    noteTurn(session, 'Hi.', undefined);
    noteReply(session, 'Hey.', false);
    noteTurn(session, 'Haha.', undefined);
    const store: MoveOutcomeStore = { save: vi.fn(async () => undefined) };
    await moveOutcomesTask(store, () => Date.now())({
      userId: 'u1',
      sessionId: 's7',
      turns: [],
      startedAt: new Date(Date.now() - 60_000),
    });
    expect(store.save).not.toHaveBeenCalled();
    expect(takeMoveLog('s7')).toBeUndefined(); // the task took it
  });

  it('with both flags off, no move log is started', () => {
    const session = {};
    installMoveLog(session, 's6', { on: vi.fn() }, []);
    expect(takeMoveLog('s6')).toBeUndefined();
  });
});
