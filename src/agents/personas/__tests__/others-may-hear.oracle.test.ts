/**
 * Oracle rows for `othersMayHearNote` (#4648): the note renders no memory fact itself, only the
 * call's "someone else may hear" state, which rests on a clock window.
 * - Independently computes the 10-minute window after another voice is heard, without reusing
 *   the module's constant, and checks the note is on exactly inside it.
 * - Proves an unknown session, an unknown voice reading (below the threshold) and the flag off
 *   are omitted (''), never guessed.
 * scripts/context-facts/__tests__/inventory.test.ts requires both describe blocks per builder.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { forgetCall, noteOtherVoice, othersMayHearNote } from '../others-may-hear.js';

const ON = { OTHERS_MAY_HEAR: 'on' };
const ORACLE_WINDOW_MS = 10 * 60 * 1_000;
const BASE_MS = Date.UTC(2026, 11, 1, 20, 0, 0);
const NOTE_START = '[Someone else may be able to hear this call.';
const session = (sessionId?: string) => ({ userData: { services: { sessionId } } });

/** Independent oracle: the note holds while less than the window has passed since the voice. */
const oracleOn = (heardAt: number, now: number): boolean =>
  now >= heardAt && now - heardAt < ORACLE_WINDOW_MS;

afterEach(() => ['oracle-1', 'oracle-2', 'oracle-3'].forEach(forgetCall));

describe('oracle: othersMayHearNote', () => {
  it.each([0, 1, 60_000, ORACLE_WINDOW_MS - 1, ORACLE_WINDOW_MS, ORACLE_WINDOW_MS + 60_000])(
    'is on exactly while the window holds, %i ms after the voice',
    (elapsed) => {
      forgetCall('oracle-1');
      noteOtherVoice('oracle-1', 0.9, 0.5, BASE_MS);
      const text = othersMayHearNote(session('oracle-1'), 'Okay.', {
        env: ON,
        now: BASE_MS + elapsed,
      });
      expect(text.startsWith(NOTE_START)).toBe(oracleOn(BASE_MS, BASE_MS + elapsed));
    }
  );
});

describe('unknown omitted: othersMayHearNote', () => {
  it('omits the note with no session id', () => {
    expect(othersMayHearNote(session(undefined), "You're on speaker.", { env: ON })).toBe('');
  });

  it('omits a voice reading at or below the threshold', () => {
    noteOtherVoice('oracle-2', 0.5, 0.5, BASE_MS);
    expect(othersMayHearNote(session('oracle-2'), 'Okay.', { env: ON, now: BASE_MS })).toBe('');
  });

  it('omits the note with the flag off', () => {
    noteOtherVoice('oracle-3', 0.9, 0.5, BASE_MS);
    expect(othersMayHearNote(session('oracle-3'), 'Okay.', { env: {}, now: BASE_MS })).toBe('');
  });
});
