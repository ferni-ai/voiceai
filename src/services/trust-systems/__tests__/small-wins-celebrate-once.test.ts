/**
 * SMALL_WIN_CELEBRATE_ONCE in small-wins.ts: follow-through counts only with a completion
 * signal, markWinCelebrated (small-win-celebrate-once.ts) is the one writer of `celebrated`, and
 * recordCelebrationResponse still records the reaction through it. Fictional callers only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../data-layer/integrations/trust-integration.js', () => ({
  indexSmallWin: vi.fn(),
}));

import { markWinCelebrated } from '../small-win-celebrate-once.js';
import {
  detectSmallWin,
  exportSmallWinsProfile,
  forgetSmallWinsUser,
  generateCelebration,
  getUncelebratedWins,
  recordCelebrationResponse,
} from '../small-wins.js';

const USER = 'member-wins-casey';

afterEach(() => {
  vi.unstubAllEnvs();
  forgetSmallWinsUser(USER);
});

const flag = (value: 'on' | 'off') => vi.stubEnv('SMALL_WIN_CELEBRATE_ONCE', value);

/** The value, or a thrown error naming what was missing, so a row fails loudly instead of on `!`. */
function present<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`expected ${what}`);
  return value;
}

/** Each phrasing on a fresh profile, so no pending intention or earlier win can match it. */
const winFor = (text: string) => {
  forgetSmallWinsUser(USER);
  return detectSmallWin(USER, text);
};

const COMPLETED = ['I finally called my sister back', 'I did it, I sent the email'];
const LOOSE = [
  'I told him I was tired',
  'I asked what time the store closes',
  'I talked to the cashier',
  "I didn't call her",
  'I made dinner',
];

describe('follow-through needs a completion signal (SMALL_WIN_CELEBRATE_ONCE on)', () => {
  it.each(COMPLETED)('"%s" is a follow-through win', (text) => {
    flag('on');
    expect(winFor(text)?.type).toBe('followed_through');
  });

  it.each(LOOSE)('"%s" is no win', (text) => {
    flag('on');
    expect(winFor(text)).toBeNull();
  });

  it('flag off: every loose phrasing still counts, as today', () => {
    flag('off');
    for (const text of LOOSE) expect(winFor(text)?.type, text).toBe('followed_through');
  });
});

describe('markWinCelebrated and recordCelebrationResponse', () => {
  it('a marked win is never offered again; the next win comes up instead', () => {
    const first = detectSmallWin(USER, 'I finally called my sister back');
    const second = detectSmallWin(USER, 'got it done at work');
    expect(generateCelebration(USER)?.win.id).toBe(first?.id);

    expect(
      markWinCelebrated(getUncelebratedWins(USER), present(first, 'first win').id)?.celebrated
    ).toBe(true);
    expect(generateCelebration(USER)?.win.id).toBe(second?.id);

    markWinCelebrated(getUncelebratedWins(USER), present(second, 'second win').id);
    expect(generateCelebration(USER)).toBeNull();
  });

  it('recordCelebrationResponse still marks the win and records the reaction', () => {
    const win = present(detectSmallWin(USER, 'I finally called my sister back'), 'a win');
    recordCelebrationResponse(USER, win.id, 'emotional');

    const stored = exportSmallWinsProfile(USER)?.wins.find((w) => w.id === win.id);
    expect(stored).toMatchObject({ celebrated: true, celebrationResponse: 'emotional' });
    expect(generateCelebration(USER)).toBeNull();
  });

  it('with two wins, recordCelebrationResponse marks only the win it names', () => {
    const first = present(detectSmallWin(USER, 'I finally called my sister back'), 'first win');
    const second = present(detectSmallWin(USER, 'got it done at work'), 'second win');
    const stored = (id: string) => exportSmallWinsProfile(USER)?.wins.find((w) => w.id === id);

    recordCelebrationResponse(USER, second.id, 'appreciated');
    expect(stored(second.id)).toMatchObject({
      celebrated: true,
      celebrationResponse: 'appreciated',
    });
    expect(stored(first.id)?.celebrated).toBe(false);
    expect(stored(first.id)?.celebrationResponse).toBeUndefined();
    expect(generateCelebration(USER)?.win.id).toBe(first.id);

    recordCelebrationResponse(USER, first.id, 'emotional');
    expect(stored(first.id)).toMatchObject({ celebrated: true, celebrationResponse: 'emotional' });
    expect(stored(second.id)?.celebrationResponse).toBe('appreciated');
    expect(generateCelebration(USER)).toBeNull();
  });

  it('a dismissed celebration still turns an enthusiastic style understated', () => {
    const win = present(detectSmallWin(USER, 'I finally called my sister back'), 'a win');
    present(exportSmallWinsProfile(USER), 'a profile').celebrationPreference = 'enthusiastic';
    recordCelebrationResponse(USER, win.id, 'dismissed');
    expect(exportSmallWinsProfile(USER)?.celebrationPreference).toBe('understated');
  });
});
