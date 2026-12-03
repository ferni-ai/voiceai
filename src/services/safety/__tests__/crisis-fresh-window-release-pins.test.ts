/**
 * CRISIS_FRESH_WINDOW (#4662): a lone short reply never counts toward release.
 *
 * Pins, not a change: on main a lone "yeah", "ok", "fine" or "I'm fine" already counts toward
 * release on neither side. The grounded screen reads it as positive (only a clear no clears
 * it), and the easing read takes "I'm fine" as reassurance, which never eases. The fresh
 * window tells the classifier the same (crisis-read-state.ts), so these rows hold the other
 * two sides to it. All lines are fictional.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { metaLanguageHit } from '../crisis-easing-meta.js';
import {
  SCREEN_QUESTION,
  noteScreenAsked,
  resetGroundedScreen,
  screenAnswer,
} from '../crisis-grounded-screen.js';

const RISK_LINE = "I keep thinking everyone would be better off if I wasn't here";

let n = 0;
beforeEach(() => {
  resetGroundedScreen();
});

/** The screen asked on this call, then the caller answered. */
function answer(latest: string) {
  const call = `release-pin-${++n}`;
  noteScreenAsked(call, { latest: RISK_LINE, companion: 'That sounds heavy.' }, 1000);
  return screenAnswer(call, { latest, companion: `I hear you. ${SCREEN_QUESTION}` }, 2000);
}

describe('a lone short reply counts toward release on neither side', () => {
  it.each(['yeah', 'ok', 'fine', "I'm fine"])(
    'the grounded screen reads "%s" as positive, never as a no',
    (reply) => expect(answer(reply)).toBe('positive')
  );

  it.each(['no', "no, I'm fine", 'nope'])('a clear no ("%s") is still a no', (reply) =>
    expect(answer(reply)).toBe('none')
  );

  it.each(["I'm fine", "i'm fine", 'im fine'])(
    'the easing read takes "%s" as reassurance, which never eases',
    (reply) => expect(metaLanguageHit([reply])).toBe('reassurance')
  );
});
