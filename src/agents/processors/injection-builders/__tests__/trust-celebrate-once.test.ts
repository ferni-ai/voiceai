/**
 * SMALL_WIN_CELEBRATE_ONCE in trust-builders.ts: once a small win's celebration is injected the
 * win is marked celebrated, so the next turn offers a different win or none. Off, the same win is
 * offered on every turn, as before. The real small-wins store picks the win; only the rest of the
 * trust context is stubbed. Fictional caller only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/data-layer/integrations/trust-integration.js', () => ({
  indexSmallWin: vi.fn(),
}));
vi.mock('../../../../memory/index.js', async (original) => ({
  ...(await original<typeof import('../../../../memory/index.js')>()),
  forgottenPassageCheck: async () => null,
}));
/** The real small-wins store, kept from the mock below so rows can record wins in it. */
const store = vi.hoisted(() => ({
  detectSmallWin: (() => null) as (userId: string, text: string) => unknown,
}));
vi.mock('../../../../services/trust-systems/index.js', async (original) => {
  const actual = await original<typeof import('../../../../services/trust-systems/index.js')>();
  store.detectSmallWin = actual.detectSmallWin;
  // The small-wins store answers the celebration exactly as buildTrustContext asks it.
  return {
    ...actual,
    buildTrustContext: (userId: string) => ({
      celebrationOpportunity: actual.generateCelebration(userId),
    }),
  };
});

import { buildTrustSystemsInjections } from '../trust-builders.js';

const detectSmallWin = (userId: string, text: string) => store.detectSmallWin(userId, text);

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A fresh fictional member per row, so no win from another row is still in the store. */
let rowCount = 0;
const freshUser = () => `member-wins-jordan-${(rowCount += 1)}`;

/** The celebration injection's text for one turn, or null when the turn carries none. */
async function celebrationOn(user: string, turn: string): Promise<string | null> {
  const ctx = {
    userText: turn,
    services: { userId: user },
    emotionalState: { primary: 'neutral', intensity: 0.2 },
    persona: { id: 'ferni' },
  };
  const { injections } = await buildTrustSystemsInjections(ctx as never);
  return injections.find((i) => i.category === 'celebration')?.content ?? null;
}

const TURNS = ['yeah', 'anyway', 'what else', 'so then', 'right'];

/** The celebration on each turn, in order; turns run one after another, as on a call. */
function celebrationsAcross(user: string, turns: string[]): Promise<Array<string | null>> {
  return turns.reduce<Promise<Array<string | null>>>(
    async (seen, turn) => [...(await seen), await celebrationOn(user, turn)],
    Promise.resolve([])
  );
}

describe('a small win is celebrated once per call (SMALL_WIN_CELEBRATE_ONCE)', () => {
  it('on: the win is injected on the first turn only, across five turns', async () => {
    vi.stubEnv('SMALL_WIN_CELEBRATE_ONCE', 'on');
    const user = freshUser();
    detectSmallWin(user, 'I finally called my sister back');

    const seen = await celebrationsAcross(user, TURNS);

    expect(seen[0]).toContain('I finally called my sister back');
    expect(seen.slice(1)).toEqual([null, null, null, null]);
  });

  it('on: after the first win is spent, the next turn picks the second win, then none', async () => {
    vi.stubEnv('SMALL_WIN_CELEBRATE_ONCE', 'on');
    const user = freshUser();
    detectSmallWin(user, 'I finally called my sister back');
    detectSmallWin(user, 'got it done at work');

    expect(await celebrationOn(user, 'yeah')).toContain('I finally called my sister back');
    expect(await celebrationOn(user, 'anyway')).toContain('got it done at work');
    expect(await celebrationOn(user, 'what else')).toBeNull();
  });

  it('off: the same win is re-offered on every turn, as before', async () => {
    vi.stubEnv('SMALL_WIN_CELEBRATE_ONCE', 'off');
    const user = freshUser();
    detectSmallWin(user, 'I finally called my sister back');

    const seen = await celebrationsAcross(user, TURNS);
    expect(seen).toHaveLength(TURNS.length);
    for (const text of seen) expect(text).toContain('I finally called my sister back');
  });
});
