/**
 * A commitment check-in's outcome goes into the life-outcome ledger as one
 * zero-PII focus_commitments entry: kept 1, partly 0.5, not yet 0, against a
 * promise of 1. Off, unconsented or held: nothing is written.
 */
import type { Firestore } from '@google-cloud/firestore';
import { describe, expect, it, vi } from 'vitest';

import type {
  OntologyPrediction,
  OntologyPredictionStore,
} from '../../../memory/ontology/index.js';
import { recordCheckInOutcome } from '../check-in-ledger.js';
import type { CheckinState } from '../checkin-state-store.js';

const NOW = new Date('2026-10-14T18:00:00.000Z');
const ON = { LIFE_OUTCOME_LEDGER: 'on', NODE_ENV: 'test' };
const consented: CheckinState = {
  consented: true,
  lastCheckinAtMs: null,
  lastCallHadCheckin: false,
};

function fakeDb() {
  const writes = new Map<string, Record<string, unknown>>();
  const doc = (path: string): unknown => ({
    collection: (name: string) => ({ doc: (id: string) => doc(`${path}/${name}/${id}`) }),
    set: async (data: Record<string, unknown>) => {
      writes.set(path, data);
    },
  });
  const db = { collection: (name: string) => ({ doc: (id: string) => doc(`${name}/${id}`) }) };
  return { db: db as unknown as Firestore, writes };
}

const input = (over: Partial<Parameters<typeof recordCheckInOutcome>[0]> = {}) => ({
  userId: 'u1',
  followUpId: 'f_c1',
  sessionId: 's1',
  outcome: 'partly' as const,
  at: NOW,
  ...over,
});

describe('recordCheckInOutcome', () => {
  it('off: no consent read and no write', async () => {
    const { db, writes } = fakeDb();
    const readState = vi.fn(async () => consented);
    const res = await recordCheckInOutcome(input(), { db, env: {}, readState });
    expect(res).toBe('flag_off');
    expect(readState).not.toHaveBeenCalled();
    expect(writes.size).toBe(0);
  });

  it.each([
    ['kept', 1],
    ['partly', 0.5],
    ['not-yet', 0],
  ] as const)('on and consented: %s is written as %d of 1', async (outcome, value) => {
    const { db, writes } = fakeDb();
    const res = await recordCheckInOutcome(input({ outcome }), {
      db,
      env: ON,
      readState: async () => consented,
    });
    expect(res).toBe('recorded');
    const [path, entry] = [...writes.entries()][0];
    expect(path).toBe('bogle_users/u1/life_outcomes/checkin_f_c1_20261014');
    expect(entry).toMatchObject({
      domain: 'focus_commitments',
      source: 'follow_through',
      horizonDays: 30,
      baselineValue: 1,
      currentValue: value,
      delta: value - 1,
      sampleDays: 1,
      recordedAt: NOW.toISOString(),
    });
    expect(JSON.stringify(entry)).not.toMatch(/said|text|run/);
  });

  it('unconsented or held for a minor: nothing is written', async () => {
    const { db, writes } = fakeDb();
    const unconsented = { ...consented, consented: false };
    expect(
      await recordCheckInOutcome(input(), { db, env: ON, readState: async () => unconsented })
    ).toBe('unconsented');
    expect(
      await recordCheckInOutcome(input(), {
        db,
        env: ON,
        readState: async () => consented,
        held: () => true,
      })
    ).toBe('minor_care_hold');
    expect(writes.size).toBe(0);
  });

  it('with COMMITMENT_FORECAST on, a recorded answer also scores the forecast', async () => {
    const { db } = fakeDb();
    const loadOutcomes = vi.fn(async () => []);
    const saved: string[] = [];
    let last: OntologyPrediction | null = null;
    const store: OntologyPredictionStore = {
      getById: async () => last,
      listByUser: async () => [],
      listByEvidenceClaim: async () => [],
      runTransaction: async (fn) =>
        fn({
          isAccountErased: async () => false,
          getById: async () => last,
          listByEvidenceClaim: async () => [],
          save: (_uid, p) => {
            last = p;
            saved.push(p.status);
          },
        }),
    };
    const env = { ...ON, COMMITMENT_FORECAST: 'on', ONTOLOGY_CORE: 'on' };
    const res = await recordCheckInOutcome(input({ outcome: 'kept' }), {
      db,
      env,
      readState: async () => consented,
      forecast: { store, loadOutcomes },
    });
    expect(res).toBe('recorded');
    expect(loadOutcomes).toHaveBeenCalledWith('u1');
    expect(saved).toEqual(['active', 'confirmed']);

    loadOutcomes.mockClear();
    const unconsented = { ...consented, consented: false };
    await recordCheckInOutcome(input(), {
      db,
      env,
      readState: async () => unconsented,
      forecast: { store, loadOutcomes },
    });
    expect(loadOutcomes).not.toHaveBeenCalled();
  });
});
