/**
 * Ferni's kept-promise forecast is made from earlier check-ins only, saved as an ontology
 * prediction and resolved with the answer, so calibration can score it against the caller's
 * own base rate. Off: nothing is read or written.
 */
import { describe, expect, it, vi } from 'vitest';

import type {
  OntologyPrediction,
  OntologyPredictionStore,
  PredictionId,
} from '../../../memory/ontology/index.js';
import { scoreCommitmentForecast } from '../commitment-forecast.js';
import type { StoredOutcomeEntry } from '../life-outcome-ledger.js';

const NOW = new Date('2026-12-28T18:00:00.000Z');
const ON = { COMMITMENT_FORECAST: 'on', ONTOLOGY_CORE: 'on', NODE_ENV: 'test' };

function memoryStore() {
  const saved = new Map<string, OntologyPrediction>();
  const key = (uid: string, id: PredictionId) => `${uid}/${id}`;
  const store: OntologyPredictionStore = {
    getById: async (uid, id) => saved.get(key(uid, id)) ?? null,
    listByUser: async () => [...saved.values()],
    listByEvidenceClaim: async () => [],
    runTransaction: async (fn) =>
      fn({
        isAccountErased: async () => false,
        getById: async (uid, id) => saved.get(key(uid, id)) ?? null,
        listByEvidenceClaim: async () => [],
        save: (uid, p) => {
          saved.set(key(uid, p.id), p);
        },
      }),
  };
  return { store, saved };
}

function entry(
  recordedAt: string,
  currentValue: number,
  over: Partial<StoredOutcomeEntry> = {}
): StoredOutcomeEntry {
  return {
    entryId: `checkin_x_${recordedAt}`,
    domain: 'focus_commitments',
    horizonDays: 30,
    source: 'follow_through',
    baselineValue: 1,
    currentValue,
    delta: currentValue - 1,
    sampleDays: 1,
    recordedAt,
    schemaVersion: 1,
    ...over,
  };
}

const input = { userId: 'u1', followUpId: 'f_c1', sessionId: 's1', at: NOW };

/** The forecast the reference forecaster makes from these ledger entries. */
async function forecastFrom(outcomes: StoredOutcomeEntry[]) {
  const { store } = memoryStore();
  return scoreCommitmentForecast(
    { ...input, outcome: 'kept' },
    { env: ON, store, loadOutcomes: async () => outcomes }
  );
}

describe('the own-base-rate forecast', () => {
  it('is the Beta(1,1)-smoothed kept rate', async () => {
    expect(await forecastFrom([])).toEqual({ status: 'scored', p: 0.5, n: 0 });
    const mixed = await forecastFrom([
      entry('2026-12-01T10:00:00.000Z', 1),
      entry('2026-12-02T10:00:00.000Z', 1),
      entry('2026-12-03T10:00:00.000Z', 0),
    ]);
    expect(mixed).toMatchObject({ n: 3 });
    expect(mixed.status === 'scored' && mixed.p).toBeCloseTo(3 / 5);
  });

  it('reads only earlier commitment check-ins', async () => {
    const got = await forecastFrom([
      entry('2026-12-20T10:00:00.000Z', 0),
      entry('2026-12-10T10:00:00.000Z', 0),
      entry(NOW.toISOString(), 1),
      entry('2026-12-11T10:00:00.000Z', 1, { source: 'micro_checkin' }),
      entry('2026-12-12T10:00:00.000Z', 1, { domain: 'wellbeing_checkin' }),
    ]);
    expect(got.status === 'scored' && got.n).toBe(2);
    expect(got.status === 'scored' && got.p).toBeCloseTo(1 / 4);
  });
});

describe('scoreCommitmentForecast', () => {
  it('off: reads nothing and saves nothing', async () => {
    const { store, saved } = memoryStore();
    const loadOutcomes = vi.fn(async () => []);
    const res = await scoreCommitmentForecast(
      { ...input, outcome: 'kept' },
      { env: { ONTOLOGY_CORE: 'on' }, store, loadOutcomes }
    );
    expect(res.status).toBe('flag_off');
    expect(loadOutcomes).not.toHaveBeenCalled();
    expect(saved.size).toBe(0);
  });

  it('forecasts from earlier answers only, then resolves with this one', async () => {
    const { store, saved } = memoryStore();
    const res = await scoreCommitmentForecast(
      { ...input, outcome: 'not-yet' },
      {
        env: ON,
        store,
        loadOutcomes: async () => [
          entry('2026-12-01T10:00:00.000Z', 1),
          entry('2026-12-08T10:00:00.000Z', 1),
          entry('2026-12-15T10:00:00.000Z', 1),
          entry(NOW.toISOString(), 0),
        ],
      }
    );
    expect(res).toEqual({ status: 'scored', p: 0.8, n: 3 });
    const [pred] = [...saved.values()];
    expect(pred.confidence).toBeCloseTo(0.8);
    expect(pred.status).toBe('falsified');
    expect(pred.outcome?.realizedScore).toBe(0);
    expect(pred.outcome?.brierError).toBeCloseTo(0.64);
    expect(pred.rationale).toBe('own-base-rate, n=3');
  });

  it('a second answer the same day replaces the first prediction', async () => {
    const { store, saved } = memoryStore();
    const deps = { env: ON, store, loadOutcomes: async () => [] };
    await scoreCommitmentForecast({ ...input, outcome: 'partly' }, deps);
    await scoreCommitmentForecast(
      { ...input, outcome: 'kept', at: new Date('2026-12-28T20:00:00.000Z') },
      deps
    );
    expect(saved.size).toBe(1);
    expect([...saved.values()][0].status).toBe('confirmed');
  });

  it('a partly kept promise resolves as partially confirmed, scored 0.5', async () => {
    const { store, saved } = memoryStore();
    await scoreCommitmentForecast(
      { ...input, outcome: 'partly' },
      { env: ON, store, loadOutcomes: async () => [] }
    );
    const [pred] = [...saved.values()];
    expect(pred.status).toBe('partially_confirmed');
    expect(pred.outcome?.realizedScore).toBe(0.5);
  });

  it('a plugged-in forecaster is saved under its own name', async () => {
    const { store, saved } = memoryStore();
    await scoreCommitmentForecast(
      { ...input, outcome: 'kept' },
      {
        env: ON,
        store,
        loadOutcomes: async () => [],
        forecast: () => ({ p: 0.9, n: 0, variance: 0.01, by: 'slow-mind' }),
      }
    );
    expect([...saved.values()][0].rationale).toBe('slow-mind, n=0');
  });

  it('ONTOLOGY_CORE off: nothing is saved', async () => {
    const { store, saved } = memoryStore();
    const res = await scoreCommitmentForecast(
      { ...input, outcome: 'kept' },
      { env: { COMMITMENT_FORECAST: 'on' }, store, loadOutcomes: async () => [] }
    );
    expect(res.status).toBe('not_saved');
    expect(saved.size).toBe(0);
  });

  it('a failing read is reported, never thrown at the check-in', async () => {
    const { store, saved } = memoryStore();
    const res = await scoreCommitmentForecast(
      { ...input, outcome: 'kept' },
      {
        env: ON,
        store,
        loadOutcomes: async () => {
          throw new Error('unavailable');
        },
      }
    );
    expect(res.status).toBe('failed');
    expect(saved.size).toBe(0);
  });
});
