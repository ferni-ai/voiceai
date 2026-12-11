/**
 * PR 1.3 tests for CallSheet guards, off-critical-path loading, rollout flag safety,
 * and zero-PII logging (with module-level logger spy snapshot captured before clearMocks).
 *
 * Fictional fixtures only: Sam Rivera, Mia, Biscuit, 555-0142, sam@example.com.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);
const loggerSpies = vi.hoisted(() => {
  const mk = (level: string) =>
    vi.fn((...args: unknown[]) => {
      logCalls.push({ level, args });
    });
  return { info: mk('info'), warn: mk('warn'), error: mk('error'), debug: mk('debug') };
});

vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../utils/safe-logger.js')>();
  const logger = { ...loggerSpies, child: () => logger };
  return { ...real, createLogger: () => logger };
});

// Snapshot references captured at module load time before any Vitest clearMocks.
const MODULE_INFO_SPY = loggerSpies.info;
const MODULE_WARN_SPY = loggerSpies.warn;

import { flagOn } from '../../../../config/env-flag.js';
import { PERSON_MODEL } from '../../../../config/flags/PERSON_MODEL.js';
import { PERSON_MODEL_READ } from '../../../../config/flags/PERSON_MODEL_READ.js';
import { buildPersonModel } from '../../../../intelligence/person-model/index.js';
import { COHORT_FLAGS } from '../../../../services/platform/cohort-flags.js';
import {
  PERSON_MODEL_STALE_DAYS,
  readPersonModel,
  savePersonModel,
  type StoredPersonModel,
} from '../../../../services/stores/person-model-store.js';
import { fakeFirestore } from '../../../../services/stores/__tests__/fake-firestore.js';
import { registerRecentTextsOwnerCheck } from '../../recent-texts-awareness.js';
import { startCallSheet } from '../index.js';
import type { CallSheetPorts } from '../ports.js';

const NOW = new Date('2026-12-09T12:00:00.000Z');
const USER_ID = 'sam-rivera-member-01';
const SENTINELS = [
  'Sam Rivera',
  'Mia',
  'Biscuit',
  '555-0142',
  'sam@example.com',
  'secret-err-sentinel-88',
] as const;

const settle = (): Promise<void> =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 15);
  });

function buildSheet(builtAt: Date, forgetGeneration = 2): StoredPersonModel {
  const model = buildPersonModel(
    {
      userId: USER_ID,
      timezone: 'America/New_York',
      summaries: [
        {
          sessionId: 'call-1',
          timestamp: builtAt.toISOString(),
          mainTopics: ['gardening'],
          openLoops: ['Adopt Biscuit from the shelter'],
        },
      ],
      temporalSnapshots: [],
      facts: [
        {
          entity: 'Mia',
          key: 'relation',
          value: 'sister',
          confidence: 0.9,
          extractedAt: builtAt.toISOString(),
        },
      ],
      factsSource: 'facts',
      relationshipNetwork: [],
      familyMembers: [],
      commitments: [],
      ferniCommitments: [],
      followThrough: [],
      worldFacts: [],
      topicPatterns: [],
      forgotten: [],
      forgetGeneration,
    },
    builtAt
  );
  return { ...model, inputHash: 'hash-sam' };
}

function makePorts(overrides: Partial<CallSheetPorts> = {}): CallSheetPorts {
  return {
    sheet: async () => buildSheet(NOW, 2),
    forgotten: async () => ({ topics: [], generation: 2 }),
    minorCare: async () => false,
    recentCrisis: async () => false,
    heldNow: () => false,
    generationSeen: () => 2,
    ...overrides,
  };
}

beforeEach(() => {
  registerRecentTextsOwnerCheck(() => true);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('PERSON_MODEL & PERSON_MODEL_READ rollout safety', () => {
  it('keeps both flags off by default and PERSON_MODEL cohort-gated (owner-first)', () => {
    expect(PERSON_MODEL.default).toBe('off');
    expect(PERSON_MODEL_READ.default).toBe('off');
    expect(flagOn('PERSON_MODEL', {})).toBe(false);
    expect(flagOn('PERSON_MODEL_READ', {})).toBe(false);
    expect(COHORT_FLAGS).toContain('PERSON_MODEL');

    const sheetSpy = vi.fn(async () => buildSheet(NOW));
    expect(startCallSheet('s-off', USER_ID, { ports: makePorts({ sheet: sheetSpy }) })).toBeNull();
    expect(sheetSpy).not.toHaveBeenCalled();
  });
});

describe('CallSheet off-critical-path + safety/freshness/forget guards', () => {
  it('loads off the critical path (+0ms greeting latency) when store never settles', () => {
    vi.stubEnv('PERSON_MODEL_READ', 'on');
    const never = new Promise<StoredPersonModel | null>(() => {});
    const t0 = performance.now();
    const pending = startCallSheet('s-fast', USER_ID, {
      ports: makePorts({ sheet: () => never }),
      now: () => NOW,
    });
    const block = pending?.take();
    const elapsedMs = performance.now() - t0;

    expect(block).toBe('');
    expect(elapsedMs).toBeLessThan(20);
  });

  it('serves a fresh sheet and skips cleanly on crisis, minor-care, STALE_DAYS, and forget bumps', async () => {
    vi.stubEnv('PERSON_MODEL_READ', 'on');

    const fresh = startCallSheet('s-hit', USER_ID, { ports: makePorts(), now: () => NOW });
    await settle();
    expect(fresh?.take()).toContain('Mia');

    const crisis = startCallSheet('s-crisis', USER_ID, {
      ports: makePorts({ recentCrisis: async () => true }),
      now: () => NOW,
    });
    const minor = startCallSheet('s-minor', USER_ID, {
      ports: makePorts({ minorCare: async () => true }),
      now: () => NOW,
    });
    const forgottenBump = startCallSheet('s-forget-bump', USER_ID, {
      ports: makePorts({ forgotten: async () => ({ topics: ['Mia'], generation: 3 }) }),
      now: () => NOW,
    });
    const corruptSheetGen = startCallSheet('s-corrupt-gen', USER_ID, {
      ports: makePorts({
        sheet: async () => ({ ...buildSheet(NOW, 2), forgetGeneration: Number.NaN }),
      }),
      now: () => NOW,
    });
    const unreadableForgotten = startCallSheet('s-unreadable', USER_ID, {
      ports: makePorts({ forgotten: async () => ({ topics: null, generation: 2 }) }),
      now: () => NOW,
    });
    const staleDate = new Date(NOW.getTime() - PERSON_MODEL_STALE_DAYS * 86_400_000);
    const stale = startCallSheet('s-stale', USER_ID, {
      ports: makePorts({ sheet: async () => buildSheet(staleDate, 2) }),
      now: () => NOW,
    });
    const heldAtTake = startCallSheet('s-held', USER_ID, {
      ports: makePorts({ heldNow: () => true }),
      now: () => NOW,
    });

    await settle();
    expect(crisis?.take()).toBe('');
    expect(minor?.take()).toBe('');
    expect(forgottenBump?.take()).toBe('');
    expect(corruptSheetGen?.take()).toBe('');
    expect(unreadableForgotten?.take()).toBe('');
    expect(stale?.take()).toBe('');
    expect(heldAtTake?.take()).toBe('');
  });

  it('invalidates cached CallSheet immediately across restart via real person-model-store', async () => {
    vi.stubEnv('PERSON_MODEL_READ', 'on');
    const fake = fakeFirestore({ directions: true });
    fake.docs.set(`bogle_users/${USER_ID}`, {});
    fake.docs.set(`bogle_users/${USER_ID}/memory_state/forgotten`, { topics: [], generation: 2 });
    const stored = buildSheet(NOW, 2);
    expect(await savePersonModel(fake.db, USER_ID, stored, stored.inputHash)).toBe('written');

    // Before forget bump: real store serves sheet to CallSheet.
    const before = startCallSheet('s-before-bump', USER_ID, {
      ports: makePorts({ sheet: (uid) => readPersonModel(fake.db, uid, { now: NOW }) }),
      now: () => NOW,
    });
    await settle();
    expect(before?.take()).toContain('Mia');

    // Persisted forget bump (e.g. another process bumps generation 2 -> 3) invalidates read.
    fake.docs.set(`bogle_users/${USER_ID}/memory_state/forgotten`, {
      topics: ['Mia'],
      generation: 3,
    });
    const after = startCallSheet('s-after-bump', USER_ID, {
      ports: makePorts({ sheet: (uid) => readPersonModel(fake.db, uid, { now: NOW }) }),
      now: () => NOW,
    });
    await settle();
    expect(after?.take()).toBe('');
  });

  it('logs zero PII sentinels even when a port throws an error carrying caller text', async () => {
    vi.stubEnv('PERSON_MODEL_READ', 'on');
    const failing = startCallSheet('s-err', USER_ID, {
      ports: makePorts({
        sheet: async () => {
          throw new TypeError(
            'Sam Rivera Mia Biscuit 555-0142 sam@example.com secret-err-sentinel-88'
          );
        },
      }),
      now: () => NOW,
    });
    await settle();
    expect(failing?.take()).toBe('');

    const infoHits =
      MODULE_INFO_SPY.mock.calls.length + logCalls.filter((c) => c.level === 'info').length;
    const warnHits =
      MODULE_WARN_SPY.mock.calls.length + logCalls.filter((c) => c.level === 'warn').length;
    expect(infoHits).toBeGreaterThan(0);
    expect(warnHits).toBeGreaterThan(0);

    const serialized = JSON.stringify(logCalls);
    for (const sentinel of SENTINELS) {
      expect(serialized).not.toContain(sentinel);
    }
  });
});
