/**
 * REACTION_SCORE: the call's band for the web app's after-call taps. Made-up callers.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { installMoveLog, noteReply, noteTurn, startMoveLog, type MoveLog } from '../move-log.js';
import { noteReactionBand, reactionBand } from '../reaction-band.js';

/** What reached each call's data channel, by session. */
const channel = vi.hoisted(
  () => new Map<string, Array<{ type: string; data?: Record<string, unknown> }>>()
);
vi.mock('../../../services/communication/frontend-signal.js', () => ({
  sendFrontendSignal: async (type: string, data: Record<string, unknown>, sessionId: string) => {
    channel.get(sessionId)?.push({ type, data });
    return true;
  },
}));
function initFrontendSignal(
  sessionId: string
): Array<{ type: string; data?: Record<string, unknown> }> {
  const sent: Array<{ type: string; data?: Record<string, unknown> }> = [];
  channel.set(sessionId, sent);
  return sent;
}

afterEach(() => {
  delete process.env.REACTION_SCORE;
  delete process.env.MOVE_OUTCOMES;
  channel.clear();
});

const tally = (scored: number, landed: number, missed: number, agreedOnly = 0) => ({
  scored,
  landed,
  missed,
  agreedOnly,
});

describe('reactionBand', () => {
  it('is none until four replies have a caller turn after them', () => {
    expect(reactionBand(tally(3, 3, 0))).toBe('none');
    expect(reactionBand(tally(4, 0, 0))).toBe('mid');
  });

  it('is low once a sixth or more of the replies missed, whatever landed', () => {
    expect(reactionBand(tally(6, 5, 1))).toBe('low');
    expect(reactionBand(tally(7, 5, 1))).toBe('high');
  });

  it('is high once a quarter landed, and a flattered "exactly" is not a landing', () => {
    expect(reactionBand(tally(4, 1, 0))).toBe('high');
    expect(reactionBand(tally(4, 0, 0, 4))).toBe('mid');
  });
});

/** A call through the real move log; the last caller turn scores the reply before it. */
function call(exchanges: Array<[string, string]>, last: string, userId = 'member-1') {
  process.env.REACTION_SCORE = 'on';
  const sessionId = `band-${Math.random()}`;
  const sent = initFrontendSignal(sessionId);
  const session = {};
  installMoveLog(session, sessionId, { on: vi.fn() }, [], userId);
  for (const [said, reply] of exchanges) {
    noteTurn(session, said, undefined);
    noteReply(session, reply, false);
  }
  noteTurn(session, last, undefined);
  return sent;
}

const FOUR: Array<[string, string]> = [
  ['I keep putting off the gym.', 'What gets in the way in the mornings?'],
  ['Exactly, the mornings.', 'Could you go after work instead?'],
  ['Maybe, I get home late.', 'How late is late?'],
  ['Around eight.', 'That is a long day.'],
];

describe('the reaction_band message', () => {
  it('sends the band, and only the band, each time it changes', async () => {
    const sent = call(FOUR, 'Yeah it really is.');
    await vi.dynamicImportSettled();
    expect(sent.map((s) => s.data)).toEqual([{ band: 'none' }, { band: 'high' }]);
    expect(sent.every((s) => s.type === 'reaction_band')).toBe(true);
  });

  it('goes low when the caller says Ferni is not listening', async () => {
    const sent = call(FOUR, 'I already told you, I get home at eight.');
    await vi.dynamicImportSettled();
    expect(sent.at(-1)?.data).toEqual({ band: 'low' });
  });

  it('is never sent with REACTION_SCORE off, even while MOVE_OUTCOMES keeps the log', async () => {
    const sent = call(FOUR, 'Yeah it really is.');
    const off = initFrontendSignal('band-off');
    process.env.REACTION_SCORE = 'off';
    process.env.MOVE_OUTCOMES = 'on';
    const session = {};
    installMoveLog(session, 'band-off', { on: vi.fn() }, [], 'member-1');
    noteTurn(session, 'Hello there.', undefined);
    await vi.dynamicImportSettled();
    expect(sent.length).toBeGreaterThan(0);
    expect(off).toEqual([]);
  });

  it('is never sent on a call without a real account', async () => {
    const sent = call(FOUR, 'Yeah it really is.', 'anon:visitor-7');
    await vi.dynamicImportSettled();
    expect(sent).toEqual([]);
  });

  it('a failed send is logged, never thrown into the turn', async () => {
    const moveLog: MoveLog = startMoveLog({}, 'band-fail');
    const send = vi.fn().mockRejectedValue(new Error('room gone'));
    expect(() => noteReactionBand(moveLog, send)).not.toThrow();
    await vi.dynamicImportSettled();
    expect(send).toHaveBeenCalledWith('reaction_band', { band: 'none' }, 'band-fail');
  });
});
