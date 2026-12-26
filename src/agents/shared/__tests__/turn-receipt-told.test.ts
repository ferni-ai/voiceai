/**
 * TURN_RECEIPT director.told: what fast-lane compaction did with the told note, by size.
 * The note's text (lines Ferni said on the call) never reaches the receipt.
 */
import { EventEmitter } from 'node:events';
import { llm } from '@livekit/agents';
import { describe, expect, it } from 'vitest';
import { compactFastLaneReminder } from '../../personas/fast-lane-compact-reminder.js';
import { formatTold } from '../../personas/told-this-call.js';
import { attachTurnReceipts, noteReminder, noteRequest } from '../turn-receipt-session.js';
import type { TurnReceipt } from '../turn-receipt.js';

const WORDS = 'haha yeah my cat knocked my mug off the desk this morning';
const PLANTED =
  'The blue heron at Lake Wren stood perfectly still for an hour that whole quiet morning.';
const OTHER =
  'Cats have a real gift for picking out the one thing on the desk that you care about most.';
const OLDEST =
  'I bet that mug had a little chip on the handle that made it your favourite one to hold.';
const NOTE = formatTold({
  names: [],
  selfStories: 0,
  repeated: [PLANTED],
  recentLines: [OTHER, OLDEST],
  askedAboutFerni: false,
});
const NOTES = [
  'Voice cadence (warm): aim for 16-24 natural spoken words.',
  NOTE,
  ...[1, 2, 3].map(
    (n) => `Background ${n}: ${'long context the fast lane can do without. '.repeat(8)}`
  ),
];
const COMPACT = { FAST_LANE_COMPACT_REMINDER: 'on' };
const KEEP = { ...COMPACT, TOLD_NOTE_SURVIVES_COMPACT: 'on' };

/** A session double driving one caller turn the way withTurnReminder and llmNode do. */
function call(session = new EventEmitter()) {
  const receipts: TurnReceipt[] = [];
  let t = 1_000_000;
  attachTurnReceipts(session as never, {
    sessionId: 'RM_test',
    userId: 'uid-1',
    persona: () => 'ferni',
    emit: (r) => receipts.push(r),
    now: () => t,
    env: {},
  });
  const metric = (m: Record<string, unknown>) => session.emit('metrics_collected', { metrics: m });
  const state = (newState: string) => session.emit('agent_state_changed', { newState });
  const item = (role: string, text: string) =>
    session.emit('conversation_item_added', {
      item: llm.ChatMessage.create({ role: role as 'user', content: text }),
    });
  const turn = (env: Record<string, string> | null, notes: string[] = NOTES) => {
    metric({ type: 'eou_metrics', endOfUtteranceDelayMs: 300, lastSpeakingTimeMs: t });
    t += 300;
    item('user', WORDS);
    state('thinking');
    const joined = notes.join(' ');
    const reminder = env
      ? compactFastLaneReminder({
          words: WORDS,
          turnNotes: notes,
          fullJoined: joined,
          held: false,
          env,
          session,
        })
      : joined;
    noteReminder(session, { reminder, directorNotes: '', offered: 0, droppedIdx: [] });
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'user', content: [WORDS, `\n\n(${reminder})`] });
    noteRequest(session, ctx, { functionTools: {} });
    t += 500;
    metric({ type: 'llm_metrics', ttftMs: 450, timestamp: t, durationMs: 700, promptTokens: 900 });
    state('speaking');
    t += 1500;
    item('assistant', 'Oh no, the mug! Was it the good one?');
    state('listening');
    return receipts.at(-1);
  };
  return { session, receipts, turn };
}

describe('TURN_RECEIPT director.told', () => {
  it('a trimmed told note is reported by size, and its text appears nowhere in the receipt', () => {
    const { receipts, turn } = call();
    const receipt = turn(KEEP);
    const told = receipt?.director.told;
    expect(told?.state).toBe('trimmed');
    expect(told?.chars).toBe(NOTE.length);
    expect(told?.sentChars).toBeGreaterThan(0);
    expect(told?.sentChars).toBeLessThan(NOTE.length);
    expect(Object.keys(told ?? {}).sort()).toEqual(['chars', 'sentChars', 'state']);
    const all = JSON.stringify(receipts);
    for (const text of [PLANTED, 'Lake Wren', 'blue heron', OTHER, 'Already said']) {
      expect(all).not.toContain(text);
    }
  });

  it('off: compaction drops it, and the receipt says so', () => {
    const receipt = call().turn(COMPACT);
    expect(receipt?.director.told).toEqual({ state: 'dropped', chars: NOTE.length, sentChars: 0 });
  });

  it('a turn that is not compacted reports the note kept whole', () => {
    const receipt = call().turn({});
    expect(receipt?.director.told).toEqual({
      state: 'kept',
      chars: NOTE.length,
      sentChars: NOTE.length,
    });
  });

  it('the next turn without a told note carries none', () => {
    const { turn } = call();
    expect(turn(KEEP)?.director.told?.state).toBe('trimmed');
    expect(
      turn(
        KEEP,
        NOTES.filter((n) => n !== NOTE)
      )?.director.told
    ).toBeUndefined();
    expect(turn(null)?.director.told).toBeUndefined();
  });

  it('CONTEXT_PACKET=on: the packet is sent instead, so nothing is reported', () => {
    const receipt = call().turn({ ...KEEP, CONTEXT_PACKET: 'on' });
    expect(receipt?.director).toBeDefined();
    expect(receipt?.director.told).toBeUndefined();
  });

  it('a session with no receipt recorder yet keeps nothing for a later one', () => {
    const bare = new EventEmitter();
    const out = compactFastLaneReminder({
      words: WORDS,
      turnNotes: NOTES,
      fullJoined: NOTES.join(' '),
      held: false,
      env: KEEP,
      session: bare,
    });
    expect(out).toContain(`"${PLANTED}"`);
    expect(call(bare).turn(null)?.director.told).toBeUndefined();
  });
});
