/**
 * PR 1.2 tests for MEMORY_ONE_STORE (off | shadow | on) and one-store-reader.ts:
 *  (a) MEMORY_ONE_STORE=off byte-identical parity and zero canonical reads,
 *  (b) shadow zero-PII parity logging (module-level logger spy snapshot taken at load time
 *      before Vitest clearMocks, asserting non-vacuous spy hits AND zero sentinel leaks),
 *  (c) on canonical recall serving OntologyClaim/Fact entries while excluding quarantined,
 *      retracted, superseded, expired, and forgotten records (and failing closed).
 *
 * Fictional fixtures only: Sam Rivera, Mia, Biscuit, 555-0142, sam@example.com.
 */
import { describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);
const loggerSpies = vi.hoisted(() => {
  const mk = (level: string) =>
    vi.fn((...args: unknown[]) => {
      logCalls.push({ level, args });
    });
  return { info: mk('info'), warn: mk('warn'), error: mk('error'), debug: mk('debug') };
});

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const logger = { ...loggerSpies, child: () => logger };
  return { ...real, createLogger: () => logger };
});

// Snapshot references captured at module load time before any Vitest clearMocks.
const MODULE_INFO_SPY = loggerSpies.info;
const MODULE_WARN_SPY = loggerSpies.warn;

import { initialBelief } from '../../domain/belief.js';
import { buildProvenanceSpan } from '../../domain/provenance.js';
import { FACT_VERSION, FACT_VERSION_V1 } from '../../facts/fact.js';
import { loadRecallSnapshot, type RecallStore } from '../session-recall.js';
import { memoryOneStoreMode, type RawCanonicalFactDoc } from '../one-store-reader.js';

const NOW = '2026-12-09T12:00:00.000Z';
const PAST = '2026-11-01T12:00:00.000Z';
const FUTURE = '2027-06-01T12:00:00.000Z';

function makeV2Doc(id: string, overrides: Record<string, unknown> = {}): RawCanonicalFactDoc {
  const { _quote, ...rest } = overrides;
  const span = buildProvenanceSpan({
    speaker: 'caller',
    sourceKind: 'after_call_summary',
    utteredAt: NOW,
    kind: 'evidence',
    sessionId: 'call-sam-1',
    quote: typeof _quote === 'string' ? _quote : 'I live in Austin with Biscuit',
  });
  return {
    id,
    data: {
      v: FACT_VERSION,
      subjectId: 'self',
      attribute: 'city',
      value: 'Austin',
      validFrom: PAST,
      validTo: null,
      learnedAt: NOW,
      retiredAt: null,
      supersededBy: null,
      sourceEpisodeId: 'call-sam-1',
      source: 'after_call',
      provenance: 'user_said',
      confidence: 0.92,
      sensitive: false,
      forgottenAt: null,
      lastConfirmedAt: NOW,
      provenanceSpan: span,
      corroborations: [],
      belief: initialBelief({ kind: 'evidence', speaker: 'caller', confidence: 0.92 }),
      epistemicState: 'asserted',
      agmLastOp: 'EXP',
      scope: [],
      supersedesIds: [],
      contradictsIds: [],
      derivedFromIds: [],
      confirmationState: 'not_required',
      retractedByUser: false,
      sourceRefs: [`dynamic_facts:${id}`],
      ...rest,
    },
  };
}

describe('MEMORY_ONE_STORE=off byte-identical parity', () => {
  it('defaults to off and produces byte-identical snapshot with zero canonical reads', async () => {
    expect(memoryOneStoreMode({})).toBe('off');
    expect(memoryOneStoreMode({ MEMORY_ONE_STORE: 'off' })).toBe('off');

    const canonicalFacts = vi.fn(async () => [makeV2Doc('c1')]);
    const legacyFacts = [
      { entityName: 'User', key: 'city', value: 'Austin', confidence: 0.9, extractedAt: NOW },
      {
        entityName: 'Biscuit',
        key: 'breed',
        value: 'golden retriever',
        confidence: 0.85,
        extractedAt: NOW,
      },
    ];
    const summaries = [{ callerProvenance: 1, followUpItems: ['Ask how Biscuit liked the park'] }];
    const baseStore: RecallStore = {
      facts: async () => legacyFacts,
      summaries: async () => summaries,
      forgotten: async () => [],
    };

    const snapBase = await loadRecallSnapshot(baseStore, 'u-sam', 3, {});
    const snapOff = await loadRecallSnapshot({ ...baseStore, canonicalFacts }, 'u-sam', 3, {
      MEMORY_ONE_STORE: 'off',
    });

    expect(snapOff).toEqual(snapBase);
    expect(canonicalFacts).not.toHaveBeenCalled();
  });
});

describe('MEMORY_ONE_STORE=shadow zero-PII parity logging', () => {
  it('returns legacy snapshot unchanged, emits non-vacuous parity metrics, and leaks zero sentinels', async () => {
    const startIdx = logCalls.length;
    const sentinels = [
      'Sam Rivera',
      'Larkspur Oncology',
      '555-0142',
      'sam@example.com',
      'secret-quote-sentinel-77',
      'Mia',
      'Biscuit',
    ];
    const store: RecallStore = {
      facts: async () => [
        {
          entityName: 'Sam Rivera',
          key: 'employer',
          value: 'Larkspur Oncology',
          confidence: 0.9,
          extractedAt: NOW,
        },
        {
          entityName: 'Biscuit',
          key: 'breed',
          value: 'golden retriever',
          confidence: 0.88,
          extractedAt: NOW,
        },
      ],
      canonicalFacts: async () => [
        makeV2Doc('c-emp', {
          subjectId: 'person:sam-rivera',
          attribute: 'employer',
          value: 'Larkspur Oncology',
          _quote: 'secret-quote-sentinel-77 at Larkspur Oncology 555-0142 sam@example.com',
        }),
        makeV2Doc('c-mia', {
          subjectId: 'person:mia',
          attribute: 'relation',
          value: 'sister',
          _quote: 'My sister Mia called from 555-0142',
        }),
      ],
      summaries: async () => [],
      forgotten: async () => [],
    };

    const legacyBaseline = await loadRecallSnapshot(store, 'u-sam-shadow', 3, {
      MEMORY_ONE_STORE: 'off',
    });
    const shadowSnap = await loadRecallSnapshot(store, 'u-sam-shadow', 3, {
      MEMORY_ONE_STORE: 'shadow',
    });
    expect(shadowSnap).toEqual(legacyBaseline);

    const newLogs = logCalls.slice(startIdx);
    const shadowLogs = newLogs.filter(
      (e) =>
        e.level === 'info' &&
        typeof e.args[0] === 'object' &&
        e.args[0] !== null &&
        (e.args[0] as Record<string, unknown>).event === 'MEMORY_ONE_STORE_SHADOW'
    );
    expect(MODULE_INFO_SPY).toBeDefined();
    expect(shadowLogs.length).toBeGreaterThanOrEqual(1);
    const payload = shadowLogs[0].args[0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      event: 'MEMORY_ONE_STORE_SHADOW',
      legacyCount: 2,
      canonicalCount: 2,
      overlapCount: 1,
      overlapRatio: 0.5,
      legacyOnlyCount: 1,
      canonicalOnlyCount: 1,
      skippedMalformedCount: 0,
      excludedInactiveCount: 0,
      excludedForgottenCount: 0,
    });
    expect(typeof payload.latencyMs).toBe('number');
    const serialized = JSON.stringify(newLogs);
    for (const s of sentinels) expect(serialized).not.toContain(s);
  });

  it('survives canonical store errors in shadow mode without altering legacy recall or leaking PII', async () => {
    const startIdx = logCalls.length;
    const store: RecallStore = {
      facts: async () => [
        { entityName: 'User', key: 'city', value: 'Austin', confidence: 0.9, extractedAt: NOW },
      ],
      canonicalFacts: async () => {
        throw new RangeError('Sam Rivera sensitive-err-sentinel-99');
      },
      summaries: async () => [],
      forgotten: async () => [],
    };

    const snap = await loadRecallSnapshot(store, 'u-sam-err', 3, { MEMORY_ONE_STORE: 'shadow' });
    expect(snap.facts.map((f) => f.value)).toEqual(['Austin']);

    const newLogs = logCalls.slice(startIdx);
    const errLogs = newLogs.filter(
      (e) =>
        e.level === 'warn' &&
        typeof e.args[0] === 'object' &&
        e.args[0] !== null &&
        (e.args[0] as Record<string, unknown>).event === 'MEMORY_ONE_STORE_SHADOW_ERROR'
    );
    expect(MODULE_WARN_SPY).toBeDefined();
    expect(errLogs.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(newLogs)).not.toContain('sensitive-err-sentinel-99');
    expect(JSON.stringify(newLogs)).not.toContain('Sam Rivera');
  });
});

describe('MEMORY_ONE_STORE=on canonical recall filtering', () => {
  it('serves active canonical OntologyClaim + upcast v1 entries and excludes quarantined/retracted/superseded/expired/forgotten', async () => {
    const legacySpy = vi.fn(async () => [
      { entityName: 'User', key: 'city', value: 'LEGACY_ONLY', confidence: 0.9 },
    ]);
    const v1Active: RawCanonicalFactDoc = {
      id: 'v1-pet',
      data: {
        v: FACT_VERSION_V1,
        subjectId: 'entity:biscuit',
        attribute: 'other',
        value: 'breed: golden retriever',
        validFrom: PAST,
        validTo: null,
        learnedAt: NOW,
        retiredAt: null,
        supersededBy: null,
        sourceEpisodeId: 'call-1',
        source: 'dynamic_facts',
        provenance: 'inferred',
        confidence: 0.85,
        sensitive: false,
        forgottenAt: null,
        lastConfirmedAt: NOW,
      },
    };
    const canonicalDocs: RawCanonicalFactDoc[] = [
      makeV2Doc('active-city', { subjectId: 'self', attribute: 'city', value: 'Austin' }),
      makeV2Doc('future-bounded', {
        subjectId: 'person:mia',
        attribute: 'goal',
        value: 'run spring marathon',
        validTo: FUTURE,
      }),
      v1Active,
      makeV2Doc('quarantined-1', {
        subjectId: 'self',
        attribute: 'employer',
        value: 'Quarantined Corp',
        epistemicState: 'quarantined',
      }),
      makeV2Doc('retracted-1', {
        subjectId: 'self',
        attribute: 'role',
        value: 'Retracted Role',
        epistemicState: 'retracted',
        retractedByUser: true,
      }),
      makeV2Doc('superseded-1', {
        subjectId: 'self',
        attribute: 'city',
        value: 'Denver',
        epistemicState: 'superseded',
        retiredAt: PAST,
      }),
      makeV2Doc('forgotten-at-1', {
        subjectId: 'self',
        attribute: 'goal',
        value: 'Hidden Goal',
        forgottenAt: NOW,
      }),
      makeV2Doc('forgotten-topic-1', {
        subjectId: 'self',
        attribute: 'employer',
        value: 'Larkspur Labs',
      }),
      makeV2Doc('expired-1', {
        subjectId: 'self',
        attribute: 'goal',
        value: 'Expired Goal',
        validTo: PAST,
      }),
      { id: 'malformed-1', data: { v: 99, junk: true } },
    ];
    const store: RecallStore = {
      facts: legacySpy,
      canonicalFacts: async () => canonicalDocs,
      summaries: async () => [],
      forgotten: async () => ['Larkspur'],
    };

    const snap = await loadRecallSnapshot(store, 'u-sam-on', 3, {
      MEMORY_ONE_STORE: 'on',
      MEMORY_VALIDITY: 'on',
    });
    expect(legacySpy).not.toHaveBeenCalled();
    expect(snap.facts.map((f) => `${f.entity}|${f.key}|${f.value}`).sort()).toEqual([
      'Biscuit|breed|golden retriever',
      'Mia|goal|run spring marathon',
      'User|city|Austin',
    ]);
    expect(snap.facts.find((f) => f.entity === 'Mia')?.invalidAt).toBe(FUTURE);
  });

  it('drops a claim below the 0.4 confidence floor and keeps one at or above it', async () => {
    const goal = (id: string, value: string, confidence: number): RawCanonicalFactDoc =>
      makeV2Doc(id, { subjectId: 'self', attribute: 'goal', value, confidence });
    const store: RecallStore = {
      facts: async () => [],
      canonicalFacts: async () => [
        goal('below-floor', 'learn the cello', 0.39),
        goal('at-floor', 'plant a lemon tree', 0.4),
        goal('above-floor', 'swim a mile', 0.45),
      ],
      summaries: async () => [],
      forgotten: async () => [],
    };
    const snap = await loadRecallSnapshot(store, 'u-sam-floor', 3, { MEMORY_ONE_STORE: 'on' });
    expect(snap.facts.map((f) => f.value).sort()).toEqual(['plant a lemon tree', 'swim a mile']);
  });

  it('fails closed when forgotten topics are unreadable in on mode', async () => {
    const store: RecallStore = {
      facts: async () => [],
      canonicalFacts: async () => [makeV2Doc('active-1')],
      summaries: async () => [],
      forgotten: async () => null,
    };
    const snap = await loadRecallSnapshot(store, 'u-sam-closed', 3, { MEMORY_ONE_STORE: 'on' });
    expect(snap.facts).toEqual([]);
  });
});
