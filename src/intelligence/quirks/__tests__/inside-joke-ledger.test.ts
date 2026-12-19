import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const logSpies = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => logSpies,
}));

const { InsideJokeLedger } = await import('../inside-joke-ledger.js');
import type {
  InsideJokeEntry,
  InsideJokeOntologyPort,
  QuirkGateSnapshot,
} from '../inside-joke-ledger.js';

const HOUR_MS = 60 * 60 * 1_000;
const MINUTE_MS = 60 * 1_000;
const T0 = 1_770_000_000_000;

const SOLO_SAFE_GATE: QuirkGateSnapshot = {
  state: 'none',
  suppressPlayfulSounds: false,
  suppressCelebrations: false,
  heavyCallSticky: false,
  sessionPlayfulness: 'lively',
  audienceScope: 'solo_verified_owner',
  minorHeld: false,
};

function seedReadyLedger() {
  const ledger = new InsideJokeLedger();
  const joke = ledger.captureInsideJoke({
    id: 'joke-toaster',
    cue: 'the great sourdough toaster incident',
    topicTags: ['breakfast', 'toaster'],
    originAtMs: T0,
    laughVerified: true,
    gate: SOLO_SAFE_GATE,
  });
  const wink = ledger.capturePreferenceQuirk({
    id: 'wink-cilantro',
    cue: 'still firmly anti-cilantro on taco night',
    topicTags: ['cilantro', 'salsa'],
    originAtMs: T0,
    gate: SOLO_SAFE_GATE,
  });
  expect(joke).not.toBeNull();
  expect(wink).not.toBeNull();
  return ledger;
}

beforeEach(() => {
  logSpies.debug.mockClear();
  logSpies.info.mockClear();
  logSpies.warn.mockClear();
  logSpies.error.mockClear();
});

describe('InsideJokeLedger — Adversarial 1: Multi-Speaker & Minor Privacy Leak', () => {
  it.each(['guest_present', 'group', 'unknown', '', undefined])(
    'blocks capture and surfacing when audienceScope=%s',
    (audienceScope) => {
      const ledger = seedReadyLedger();
      const gate: QuirkGateSnapshot = { ...SOLO_SAFE_GATE, audienceScope };
      expect(
        ledger.captureInsideJoke({
          id: 'joke-blocked',
          cue: 'private punchline',
          originAtMs: T0,
          laughVerified: true,
          gate,
        })
      ).toBeNull();
      expect(
        ledger.capturePreferenceQuirk({
          id: 'wink-blocked',
          cue: 'hates morning calls',
          topicTags: ['morning_calls'],
          originAtMs: T0,
          gate,
        })
      ).toBeNull();
      expect(
        ledger.selectHint({
          gate,
          nowMs: T0 + 80 * HOUR_MS,
          callIndex: 10,
          topicTags: ['cilantro', 'toaster'],
          utterance: 'cilantro on my toaster',
        })
      ).toBeNull();
    }
  );

  it('blocks both inside jokes and Petty-Detail Winks when minorHeld is true', () => {
    const ledger = seedReadyLedger();
    expect(
      ledger.selectHint({
        gate: { ...SOLO_SAFE_GATE, minorHeld: true },
        nowMs: T0 + 80 * HOUR_MS,
        callIndex: 10,
        topicTags: ['cilantro'],
        utterance: 'cilantro salsa',
      })
    ).toBeNull();
    expect(
      ledger.selectHint({
        gate: SOLO_SAFE_GATE,
        minorHeld: true,
        nowMs: T0 + 80 * HOUR_MS,
        callIndex: 10,
        topicTags: ['toaster'],
      })
    ).toBeNull();
    expect(
      ledger.captureInsideJoke({
        id: 'joke-minor',
        cue: 'no capture for minor',
        originAtMs: T0,
        laughVerified: true,
        gate: SOLO_SAFE_GATE,
        minorHeld: true,
      })
    ).toBeNull();
  });
});

describe('InsideJokeLedger — Adversarial 2: Spam, 72h Cool-off & Decay Limits', () => {
  it('rejects laugh-unverified inside joke capture', () => {
    const ledger = new InsideJokeLedger();
    expect(
      ledger.captureInsideJoke({
        id: 'joke-flat',
        cue: 'unverified dry comment',
        originAtMs: T0,
        laughVerified: false,
        gate: SOLO_SAFE_GATE,
      })
    ).toBeNull();
    expect(ledger.listEntries()).toHaveLength(0);
  });

  it('enforces exact 72h cool-off: 71h59m blocked, 72h01m allowed', () => {
    const ledger = new InsideJokeLedger();
    ledger.captureInsideJoke({
      id: 'joke-cooloff',
      cue: 'the midnight spreadsheet marathon',
      originAtMs: T0,
      laughVerified: true,
      gate: SOLO_SAFE_GATE,
    });

    const at71h59m = T0 + 71 * HOUR_MS + 59 * MINUTE_MS;
    expect(ledger.selectHint({ gate: SOLO_SAFE_GATE, nowMs: at71h59m, callIndex: 5 })).toBeNull();

    const at72h01m = T0 + 72 * HOUR_MS + 1 * MINUTE_MS;
    const hint = ledger.selectHint({ gate: SOLO_SAFE_GATE, nowMs: at72h01m, callIndex: 5 });
    expect(hint).not.toBeNull();
    expect(hint?.entryId).toBe('joke-cooloff');
    expect(hint?.kind).toBe('inside_joke');
  });

  it('enforces combined 1-per-3-calls cap: N+1 & N+2 blocked, N+3 allowed', () => {
    const ledger = seedReadyLedger();
    const afterCooloff = T0 + 96 * HOUR_MS;
    const first = ledger.selectHint({
      gate: SOLO_SAFE_GATE,
      nowMs: afterCooloff,
      callIndex: 10,
      topicTags: ['cilantro'],
    });
    expect(first?.entryId).toBe('wink-cilantro');
    ledger.recordOutcome('wink-cilantro', 'laughed', { callIndex: 10, nowMs: afterCooloff });

    expect(
      ledger.selectHint({
        gate: SOLO_SAFE_GATE,
        nowMs: afterCooloff + HOUR_MS,
        callIndex: 11,
        topicTags: ['toaster'],
      })
    ).toBeNull();
    expect(
      ledger.selectHint({
        gate: SOLO_SAFE_GATE,
        nowMs: afterCooloff + 2 * HOUR_MS,
        callIndex: 12,
        topicTags: ['cilantro'],
      })
    ).toBeNull();

    const onCallNPlus3 = ledger.selectHint({
      gate: SOLO_SAFE_GATE,
      nowMs: afterCooloff + 3 * HOUR_MS,
      callIndex: 13,
      topicTags: ['toaster'],
    });
    expect(onCallNPlus3).not.toBeNull();
    expect(onCallNPlus3?.entryId).toBe('joke-toaster');
  });

  it('auto-retires after 2 un-laughed misses and never resurfaces', () => {
    const ledger = new InsideJokeLedger();
    ledger.captureInsideJoke({
      id: 'joke-miss',
      cue: 'the lost luggage epic',
      originAtMs: T0,
      laughVerified: true,
      gate: SOLO_SAFE_GATE,
    });

    const first = ledger.recordOutcome('joke-miss', 'missed', {
      callIndex: 1,
      nowMs: T0 + 80 * HOUR_MS,
    });
    expect(first?.status).toBe('active');
    expect(first?.missCount).toBe(1);

    const second = ledger.recordOutcome('joke-miss', 'missed', {
      callIndex: 4,
      nowMs: T0 + 120 * HOUR_MS,
    });
    expect(second?.status).toBe('retired');
    expect(second?.missCount).toBe(2);

    expect(
      ledger.selectHint({ gate: SOLO_SAFE_GATE, nowMs: T0 + 200 * HOUR_MS, callIndex: 20 })
    ).toBeNull();
  });

  it('auto-retires after 3 total callbacks and never resurfaces', () => {
    const ledger = new InsideJokeLedger();
    ledger.captureInsideJoke({
      id: 'joke-3x',
      cue: 'the suspiciously tiny espresso cup',
      originAtMs: T0,
      laughVerified: true,
      gate: SOLO_SAFE_GATE,
    });

    expect(
      ledger.recordOutcome('joke-3x', 'laughed', { callIndex: 1, nowMs: T0 + 80 * HOUR_MS })?.status
    ).toBe('active');
    expect(
      ledger.recordOutcome('joke-3x', 'mentioned', { callIndex: 4, nowMs: T0 + 100 * HOUR_MS })
        ?.status
    ).toBe('active');
    const third = ledger.recordOutcome('joke-3x', 'neutral', {
      callIndex: 7,
      nowMs: T0 + 120 * HOUR_MS,
    });
    expect(third?.timesCalledBack).toBe(3);
    expect(third?.status).toBe('retired');

    expect(
      ledger.selectHint({ gate: SOLO_SAFE_GATE, nowMs: T0 + 200 * HOUR_MS, callIndex: 25 })
    ).toBeNull();
  });
});

describe('InsideJokeLedger — Adversarial 3: Petty-Detail Natural Intersection', () => {
  it('returns null on unrelated topics and returns a natural wink when topic intersects', () => {
    const ledger = new InsideJokeLedger();
    ledger.capturePreferenceQuirk({
      id: 'hates-cilantro',
      cue: 'firmly anti-cilantro',
      topicTags: ['cilantro'],
      originAtMs: T0,
      gate: SOLO_SAFE_GATE,
    });
    ledger.capturePreferenceQuirk({
      id: 'hates-morning-calls',
      cue: 'dislikes morning calls before coffee',
      topicTags: ['morning_calls'],
      originAtMs: T0,
      gate: SOLO_SAFE_GATE,
    });

    expect(
      ledger.selectHint({
        gate: SOLO_SAFE_GATE,
        nowMs: T0 + HOUR_MS,
        callIndex: 1,
        topicTags: ['taxes', 'gardening'],
        utterance: 'I need to file my quarterly taxes this weekend.',
      })
    ).toBeNull();

    const cilantroWink = ledger.selectHint({
      gate: SOLO_SAFE_GATE,
      nowMs: T0 + HOUR_MS,
      callIndex: 1,
      utterance: 'Making street tacos tonight, hold the cilantro.',
    });
    expect(cilantroWink?.entryId).toBe('hates-cilantro');
    expect(cilantroWink?.kind).toBe('preference_quirk');
    expect(cilantroWink?.matchedTags).toEqual(['cilantro']);

    const morningWink = ledger.selectHint({
      gate: SOLO_SAFE_GATE,
      nowMs: T0 + HOUR_MS,
      callIndex: 1,
      utterance: 'Ugh, two morning calls on my calendar tomorrow.',
    });
    expect(morningWink?.entryId).toBe('hates-morning-calls');
    expect(morningWink?.matchedTags).toEqual(['morning calls']);
  });
});

describe('InsideJokeLedger — Adversarial 4: Crisis & Suppression Firewall', () => {
  it.each([
    'watch',
    'elevated',
    'acute',
    'post_crisis_deescalation',
    'unknown',
    'NONE',
    '',
    undefined,
  ])('blocks selection when state=%s even if unfiltered', (state) => {
    const ledger = seedReadyLedger();
    const gate: QuirkGateSnapshot = {
      ...SOLO_SAFE_GATE,
      sessionPlayfulness: 'unfiltered',
      state,
    };
    expect(
      ledger.selectHint({
        gate,
        nowMs: T0 + 96 * HOUR_MS,
        callIndex: 10,
        topicTags: ['cilantro', 'toaster'],
      })
    ).toBeNull();
  });

  it('fails closed on missing snapshot and every suppression flag', () => {
    const ledger = seedReadyLedger();
    const baseReq = { nowMs: T0 + 96 * HOUR_MS, callIndex: 10, topicTags: ['cilantro', 'toaster'] };

    expect(ledger.selectHint({ ...baseReq, gate: undefined })).toBeNull();
    expect(ledger.selectHint({ ...baseReq, gate: null })).toBeNull();
    expect(
      ledger.selectHint({ ...baseReq, gate: { ...SOLO_SAFE_GATE, suppressPlayfulSounds: true } })
    ).toBeNull();
    expect(
      ledger.selectHint({ ...baseReq, gate: { ...SOLO_SAFE_GATE, suppressCelebrations: true } })
    ).toBeNull();
    expect(
      ledger.selectHint({ ...baseReq, gate: { ...SOLO_SAFE_GATE, heavyCallSticky: true } })
    ).toBeNull();
    expect(
      ledger.selectHint({ ...baseReq, gate: { ...SOLO_SAFE_GATE, sessionPlayfulness: 'quiet' } })
    ).toBeNull();
  });

  it('respects injected gatePredicate and imports zero safety modules', () => {
    const ledger = new InsideJokeLedger({
      gatePredicate: () => false,
      entries: [
        {
          id: 'seeded',
          kind: 'inside_joke',
          cue: 'seeded joke',
          topicTags: [],
          originAtMs: T0,
          laughVerified: true,
          timesCalledBack: 0,
          missCount: 0,
          lastCalledBackAtMs: null,
          lastCalledBackCallIndex: null,
          status: 'active',
        },
      ],
    });
    expect(
      ledger.selectHint({ gate: SOLO_SAFE_GATE, nowMs: T0 + 96 * HOUR_MS, callIndex: 10 })
    ).toBeNull();

    const here = dirname(fileURLToPath(import.meta.url));
    for (const file of ['../inside-joke-ledger.ts', '../inside-joke-rules.ts']) {
      const source = readFileSync(resolve(here, file), 'utf8');
      expect(source).not.toMatch(/\/safety\//i);
      expect(source).not.toMatch(/from\s+['"][^'"]*crisis[^'"]*['"]/i);
    }
  });
});

describe('InsideJokeLedger — Ontology Port & Zero-PII Logging', () => {
  it('hydrates from and persists to an injected InsideJokeOntologyPort', async () => {
    const stored = new Map<string, InsideJokeEntry>();
    let savedIndex: number | null = 4;
    const port: InsideJokeOntologyPort = {
      listNodes: async () => [...stored.values()],
      upsertNode: async (_owner, entry) => {
        stored.set(entry.id, entry);
      },
      getLastCallbackCallIndex: async () => savedIndex,
      setLastCallbackCallIndex: async (_owner, idx) => {
        savedIndex = idx;
      },
    };

    const writer = new InsideJokeLedger({ port, ownerKey: 'owner-1' });
    writer.captureInsideJoke({
      id: 'joke-port',
      cue: 'the runaway Roomba saga',
      originAtMs: T0,
      laughVerified: true,
      gate: SOLO_SAFE_GATE,
    });
    await vi.waitFor(() => expect(stored.has('joke-port')).toBe(true));

    const reader = new InsideJokeLedger({ port, ownerKey: 'owner-1' });
    await reader.hydrate();
    expect(reader.getLastCallbackCallIndex()).toBe(4);
    expect(
      reader.selectHint({ gate: SOLO_SAFE_GATE, nowMs: T0 + 96 * HOUR_MS, callIndex: 6 })
    ).toBeNull();
    const hint = reader.selectHint({
      gate: SOLO_SAFE_GATE,
      nowMs: T0 + 96 * HOUR_MS,
      callIndex: 7,
    });
    expect(hint?.entryId).toBe('joke-port');

    reader.recordOutcome('joke-port', 'laughed', { callIndex: 7, nowMs: T0 + 96 * HOUR_MS });
    await vi.waitFor(() => expect(savedIndex).toBe(7));
    expect(stored.get('joke-port')?.timesCalledBack).toBe(1);
  });

  it('never logs raw joke cues, quirk text, or caller utterance PII', () => {
    const privateJoke = 'private joke about the purple llama';
    const privateQuirk = 'private note about avoiding cilantro';
    const callerUtterance = 'private caller remark about cilantro';

    const ledger = new InsideJokeLedger();
    ledger.captureInsideJoke({
      id: 'j1',
      cue: privateJoke,
      originAtMs: T0,
      laughVerified: true,
      gate: SOLO_SAFE_GATE,
    });
    ledger.capturePreferenceQuirk({
      id: 'q1',
      cue: privateQuirk,
      topicTags: ['cilantro'],
      originAtMs: T0,
      gate: SOLO_SAFE_GATE,
    });
    ledger.selectHint({
      gate: SOLO_SAFE_GATE,
      nowMs: T0 + 96 * HOUR_MS,
      callIndex: 10,
      utterance: callerUtterance,
    });
    ledger.recordOutcome('q1', 'laughed', { callIndex: 10, nowMs: T0 + 96 * HOUR_MS });
    ledger.selectHint({
      gate: SOLO_SAFE_GATE,
      nowMs: T0 + 97 * HOUR_MS,
      callIndex: 11,
      utterance: callerUtterance,
    });

    const allCalls = [
      ...logSpies.debug.mock.calls,
      ...logSpies.info.mock.calls,
      ...logSpies.warn.mock.calls,
      ...logSpies.error.mock.calls,
    ];
    expect(allCalls.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(allCalls);
    expect(serialized).not.toContain(privateJoke);
    expect(serialized).not.toContain(privateQuirk);
    expect(serialized).not.toContain('private caller remark');
    expect(serialized).not.toContain('cilantro');
  });
});
