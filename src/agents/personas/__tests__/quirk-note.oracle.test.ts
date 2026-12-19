/**
 * Oracle rows for the call-history and quirk-playback facts rendered by `quirkTurnNote` (#4648):
 * - Independently computes inside-joke callback eligibility across call-index gaps (`>= 3` calls),
 *   72-hour cool-off, and retirement thresholds (`timesCalledBack < 3`, `missCount < 2`), plus
 *   the 3-minute quirk playback ask window, without reusing `inside-joke-rules.ts` constants.
 * - Proves unknown/missing/ineligible call history, gate, session, or playback state is omitted
 *   (fails closed to `''`), never fabricated.
 * scripts/context-facts/__tests__/inventory.test.ts requires both describe blocks per builder.
 */
import { llm } from '@livekit/agents';
import { describe, expect, it } from 'vitest';

import type { InsideJokeEntry, QuirkGateSnapshot } from '../../../intelligence/quirks/index.js';
import { recordQuirk, takeQuirks } from '../../../services/session/quirk-log.js';
import { quirkTurnNote } from '../quirk-note.js';

const HOUR_MS = 60 * 60 * 1_000;
const ORACLE_COOL_OFF_HOURS = 72;
const ORACLE_MIN_CALL_GAP = 3;
const ORACLE_ASK_WINDOW_MS = 3 * 60_000;
const BASE_MS = Date.UTC(2026, 9, 1, 12, 0, 0);

const SOLO_GATE: QuirkGateSnapshot = {
  state: 'none',
  suppressPlayfulSounds: false,
  suppressCelebrations: false,
  heavyCallSticky: false,
  sessionPlayfulness: 'lively',
  audienceScope: 'solo_verified_owner',
  minorHeld: false,
};

const CALLBACK_ENV = {
  QUIRK_AWARENESS: 'off',
  INSIDE_JOKE_CALLBACKS: 'on',
};

function makeChat(replyAt: number): llm.ChatContext {
  const chat = llm.ChatContext.empty();
  chat.addMessage({ role: 'assistant', content: 'Sounds good.', createdAt: replyAt });
  return chat;
}

function makeEntry(overrides: Partial<InsideJokeEntry> = {}): InsideJokeEntry {
  return {
    id: 'oracle-joke-1',
    kind: 'inside_joke',
    cue: 'the burnt sourdough toaster incident',
    topicTags: ['breakfast'],
    originAtMs: BASE_MS,
    laughVerified: true,
    timesCalledBack: 0,
    missCount: 0,
    lastCalledBackAtMs: null,
    lastCalledBackCallIndex: null,
    status: 'active',
    ...overrides,
  };
}

/** Independent oracle for callback eligibility across call history and elapsed hours. */
function oracleCallbackAllowed(params: {
  callIndex: number;
  lastCallbackCallIndex: number | null;
  elapsedHours: number;
  timesCalledBack: number;
  missCount: number;
}): boolean {
  if (!Number.isInteger(params.callIndex) || params.callIndex < 0) return false;
  if (params.elapsedHours < ORACLE_COOL_OFF_HOURS) return false;
  if (params.timesCalledBack >= 3 || params.missCount >= 2) return false;
  if (params.lastCallbackCallIndex !== null) {
    if (!Number.isInteger(params.lastCallbackCallIndex) || params.lastCallbackCallIndex < 0) {
      return false;
    }
    if (params.callIndex - params.lastCallbackCallIndex < ORACLE_MIN_CALL_GAP) return false;
  }
  return true;
}

describe('oracle: quirkTurnNote', () => {
  it('enforces call-index gap (>= 3 calls) and 72h cool-off across call-history sweeps', () => {
    const entry = makeEntry();
    const expectedNote =
      '[Optional light callback if it fits naturally (skip if it feels forced): the burnt sourdough toaster incident.]';

    for (const lastCallbackCallIndex of [null, 0, 2, 5]) {
      for (const callIndex of [0, 1, 2, 3, 4, 5, 7, 8, 10]) {
        for (const elapsedHours of [0, 71, 72, 96]) {
          const now = BASE_MS + elapsedHours * HOUR_MS;
          const note = quirkTurnNote(
            undefined,
            makeChat(now - 10_000),
            'Thinking about breakfast today',
            {
              now,
              callback: {
                gate: SOLO_GATE,
                callIndex,
                lastCallbackCallIndex,
                entries: [entry],
                topicTags: ['breakfast'],
              },
            },
            CALLBACK_ENV
          );
          const expected = oracleCallbackAllowed({
            callIndex,
            lastCallbackCallIndex,
            elapsedHours,
            timesCalledBack: 0,
            missCount: 0,
          })
            ? expectedNote
            : '';
          expect(
            note,
            `last=${String(lastCallbackCallIndex)} call=${callIndex} elapsed=${elapsedHours}h`
          ).toBe(expected);
        }
      }
    }
  });

  it('retires entries at 3 callbacks or 2 misses and respects the 3-minute playback ask window', () => {
    const now = BASE_MS + 100 * HOUR_MS;
    for (const timesCalledBack of [0, 2, 3]) {
      for (const missCount of [0, 1, 2]) {
        const note = quirkTurnNote(
          undefined,
          makeChat(now - 10_000),
          'breakfast time',
          {
            now,
            callback: {
              gate: SOLO_GATE,
              callIndex: 10,
              lastCallbackCallIndex: null,
              entries: [makeEntry({ timesCalledBack, missCount })],
              topicTags: ['breakfast'],
            },
          },
          CALLBACK_ENV
        );
        const eligible = oracleCallbackAllowed({
          callIndex: 10,
          lastCallbackCallIndex: null,
          elapsedHours: 100,
          timesCalledBack,
          missCount,
        });
        expect(note.length > 0, `callbacks=${timesCalledBack} misses=${missCount}`).toBe(eligible);
      }
    }

    const sessionId = 'oracle-ask-window';
    takeQuirks(sessionId);
    recordQuirk(
      sessionId,
      { kind: 'whistle', source: 'clip', at: BASE_MS },
      { QUIRK_AWARENESS: 'on' }
    );
    const inside = quirkTurnNote(
      sessionId,
      makeChat(BASE_MS + 1_000),
      'were you whistling just now?',
      { now: BASE_MS + ORACLE_ASK_WINDOW_MS },
      { QUIRK_AWARENESS: 'on', INSIDE_JOKE_CALLBACKS: 'off' }
    );
    const expired = quirkTurnNote(
      sessionId,
      makeChat(BASE_MS + 1_000),
      'were you whistling just now?',
      { now: BASE_MS + ORACLE_ASK_WINDOW_MS + 1 },
      { QUIRK_AWARENESS: 'on', INSIDE_JOKE_CALLBACKS: 'off' }
    );
    takeQuirks(sessionId);
    expect(inside).toContain('whistled');
    expect(expired).toBe('');
  });
});

describe('unknown omitted: quirkTurnNote', () => {
  const now = BASE_MS + 96 * HOUR_MS;
  const chat = makeChat(now - 10_000);
  const entry = makeEntry();

  it.each<[string, Parameters<typeof quirkTurnNote>[3], Record<string, string | undefined>]>([
    ['no callback input', { now }, CALLBACK_ENV],
    [
      'missing gate snapshot',
      { now, callback: { gate: undefined, callIndex: 10, entries: [entry] } },
      CALLBACK_ENV,
    ],
    [
      'null gate snapshot',
      { now, callback: { gate: null, callIndex: 10, entries: [entry] } },
      CALLBACK_ENV,
    ],
    [
      'non-baseline crisis state',
      {
        now,
        callback: {
          gate: { ...SOLO_GATE, state: 'elevated' },
          callIndex: 10,
          entries: [entry],
          topicTags: ['breakfast'],
        },
      },
      CALLBACK_ENV,
    ],
    [
      'minor held',
      {
        now,
        callback: {
          gate: SOLO_GATE,
          callIndex: 10,
          entries: [entry],
          topicTags: ['breakfast'],
          minorHeld: true,
        },
      },
      CALLBACK_ENV,
    ],
    [
      'invalid negative call index',
      {
        now,
        callback: {
          gate: SOLO_GATE,
          callIndex: -1,
          entries: [entry],
          topicTags: ['breakfast'],
        },
      },
      CALLBACK_ENV,
    ],
    [
      'empty ledger entries',
      {
        now,
        callback: {
          gate: SOLO_GATE,
          callIndex: 10,
          entries: [],
          topicTags: ['breakfast'],
        },
      },
      CALLBACK_ENV,
    ],
    [
      'feature flag off',
      {
        now,
        callback: {
          gate: SOLO_GATE,
          callIndex: 10,
          entries: [entry],
          topicTags: ['breakfast'],
        },
      },
      { QUIRK_AWARENESS: 'off', INSIDE_JOKE_CALLBACKS: 'off' },
    ],
  ])('%s: emits no fabricated callback or quirk note', (_label, turn, env) => {
    expect(quirkTurnNote(undefined, chat, 'breakfast time', turn, env)).toBe('');
  });
});
