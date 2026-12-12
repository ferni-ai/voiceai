import { describe, expect, it, vi } from 'vitest';

const loggedByModule = vi.hoisted(() => new Map<string, unknown[][]>());

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: (opts: string | { module?: string }) => {
      const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
      const record = (...args: unknown[]) => {
        const list = loggedByModule.get(mod) ?? [];
        list.push(args);
        loggedByModule.set(mod, list);
      };
      const logger = {
        debug: vi.fn(record),
        info: vi.fn(record),
        warn: vi.fn(record),
        error: vi.fn(record),
        child: () => logger,
      };
      return logger;
    },
  };
});

vi.mock('../../../services/outreach/outreach-intelligence.js', () => ({
  eraseUserOutreachData: vi.fn(async () => undefined),
}));

vi.mock('../../../services/identity/firebase-auth.js', () => ({
  ensureFirebaseAdmin: () => false,
}));

import {
  resetCallerStyleProfile,
  writeStyleProfile,
} from '../../../agents/personas/style-profile.js';
import { resolveCallerEndpointing } from '../../../agents/shared/turn-patience.js';
import { runNightlyStyleLearnerForUser } from '../../../jobs/nightly-style-learner.js';
import {
  ERASED_USER_SUBCOLLECTIONS,
  eraseUserRecord,
  findUserRecordRemnants,
} from '../../../services/platform/erase-user-record.js';
import {
  EXPORTED_STORES,
  KNOWN_USER_STORES,
} from '../../../services/platform/user-records-export.js';
import type { OwnedStore } from '../../../services/platform/user-stores.js';
import {
  createNeutralInteractionPolicy,
  DEFAULT_DELAYED_REWARD_WEIGHTS,
  DEFAULT_ENDPOINTING_POLICY,
  evaluatePreActionClarification,
  RewardPurityError,
  assertRewardPurity,
  type DelayedOutcomeObservation,
  type EndpointingCallSignal,
} from '../index.js';

function createErasableFirestore(seed: Record<string, Record<string, unknown>>) {
  const docs = new Map<string, Record<string, unknown>>(Object.entries(seed));
  const deletedPaths: string[] = [];

  const under = (prefix: string) => [...docs.keys()].filter((p) => p.startsWith(`${prefix}/`));

  const makeCollection = (prefix: string): Record<string, unknown> => ({
    path: prefix,
    doc: (id: string) => makeDoc(`${prefix}/${id}`),
    limit: () => ({
      get: async () => {
        const hits = under(prefix);
        return { empty: hits.length === 0, docs: hits.map((p) => ({ ref: makeDoc(p) })) };
      },
    }),
  });

  const makeDoc = (path: string): Record<string, unknown> => ({
    path,
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? (docs.get(path) ?? {}) : {};
      docs.set(path, { ...prev, ...data });
    },
    update: async (data: Record<string, unknown>) => {
      if (!docs.has(path)) throw Object.assign(new Error('5 NOT_FOUND'), { code: 5 });
      docs.set(path, { ...docs.get(path), ...data });
    },
    collection: (sub: string) => makeCollection(`${path}/${sub}`),
    listCollections: async () =>
      [...new Set(under(path).map((p) => p.slice(path.length + 1).split('/')[0]))].map((id) => ({
        id,
      })),
  });

  const db = {
    collection: (name: string) => makeCollection(name),
    recursiveDelete: async (ref: { path: string }) => {
      deletedPaths.push(ref.path);
      for (const p of [ref.path, ...under(ref.path)]) docs.delete(p);
    },
  } as unknown as FirebaseFirestore.Firestore;

  return { db, docs, deletedPaths };
}

describe('GDPR erasure, export registration, and zero-PII logger audit', () => {
  it('registers style_profile in erase-user-record & user-records-export and leaves 0 residual docs', async () => {
    expect(ERASED_USER_SUBCOLLECTIONS).toContain('style_profile');
    expect(EXPORTED_STORES.bogle_users).toContain('style_profile');
    expect(KNOWN_USER_STORES).toContain('bogle_users/{uid}/style_profile');

    const { db, docs, deletedPaths } = createErasableFirestore({
      'bogle_users/uid-sam-rivera': { displayName: 'Sam Rivera' },
      'bogle_users/uid-sam-rivera/style_profile/current': { v: 2, callsObserved: 8 },
      'bogle_users/uid-sam-rivera/style_profile/endpointing': { endThreshold: 0.17 },
      'bogle_users/uid-mia/style_profile/current': { v: 2, callsObserved: 4 },
      'bogle_users/uid-mia/style_profile/endpointing': { endThreshold: 0.22 },
    });

    const stores: OwnedStore[] = [{ collection: 'bogle_users', doc: 'uid' }];
    await eraseUserRecord('uid-sam-rivera', db, stores, []);

    // Phase 0 erases style_profile explicitly, page by page, before the root record goes.
    expect(deletedPaths).toContain('bogle_users/uid-sam-rivera/style_profile/current');
    expect(deletedPaths).toContain('bogle_users/uid-sam-rivera/style_profile/endpointing');
    const samRemnants = [...docs.keys()].filter((k) =>
      k.startsWith('bogle_users/uid-sam-rivera/style_profile')
    );
    expect(samRemnants).toHaveLength(0);
    expect(await findUserRecordRemnants(db, 'uid-sam-rivera', stores)).toEqual([]);
    expect(docs.has('bogle_users/uid-mia/style_profile/current')).toBe(true);
    expect(docs.has('bogle_users/uid-mia/style_profile/endpointing')).toBe(true);
  });

  it('fails closed in phase 0 when style_profile remnants survive or cannot be verified', async () => {
    const stores: OwnedStore[] = [{ collection: 'bogle_users', doc: 'uid' }];

    const surviving = createErasableFirestore({
      'bogle_users/uid-stuck': { displayName: 'Sam Rivera' },
      'bogle_users/uid-stuck/style_profile/current': { v: 2 },
    });
    const stuckDb = {
      ...surviving.db,
      recursiveDelete: async () => undefined,
    } as unknown as FirebaseFirestore.Firestore;
    await expect(eraseUserRecord('uid-stuck', stuckDb, stores, [])).rejects.toThrow(
      'bogle_users/{uid}/style_profile'
    );

    const unreadable = createErasableFirestore({
      'bogle_users/uid-unreadable': { displayName: 'Sam Rivera' },
      'bogle_users/uid-unreadable/style_profile/current': { v: 2 },
    });
    const baseCollection = unreadable.db.collection.bind(unreadable.db);
    const unreadableDb = {
      ...unreadable.db,
      collection: (name: string) => {
        const col = baseCollection(name);
        return {
          ...col,
          doc: (id: string) => {
            const docRef = col.doc(id);
            return {
              ...docRef,
              collection: (sub: string) => ({
                path: `${name}/${id}/${sub}`,
                doc: (subId: string) => docRef.collection(sub).doc(subId),
                limit: () => ({
                  get: async () => {
                    throw new Error('permission denied on bogle_users/uid-unreadable');
                  },
                }),
              }),
            };
          },
        };
      },
    } as unknown as FirebaseFirestore.Firestore;
    await expect(eraseUserRecord('uid-unreadable', unreadableDb, stores, [])).rejects.toThrow(
      'User record not fully erased: bogle_users/{uid}/style_profile'
    );
  });

  it('erases style_profile via tier-2 root deletion when doc().collection() lacks path or limit', async () => {
    const docs = new Map<string, Record<string, unknown>>([
      ['bogle_users/uid-minimal', { displayName: 'Sam Rivera' }],
      ['bogle_users/uid-minimal/style_profile/current', { v: 2 }],
    ]);
    const under = (prefix: string) => [...docs.keys()].filter((p) => p.startsWith(`${prefix}/`));
    const makeDoc = (path: string): Record<string, unknown> => ({
      path,
      get: async () => ({ exists: docs.has(path) }),
      update: async (data: Record<string, unknown>) => {
        if (!docs.has(path)) throw Object.assign(new Error('5 NOT_FOUND'), { code: 5 });
        docs.set(path, { ...docs.get(path), ...data });
      },
      collection: (sub: string) => ({ doc: (id: string) => makeDoc(`${path}/${sub}/${id}`) }),
      listCollections: async () =>
        [...new Set(under(path).map((p) => p.slice(path.length + 1).split('/')[0]))].map((id) => ({
          id,
        })),
    });
    const db = {
      collection: (name: string) => ({ doc: (id: string) => makeDoc(`${name}/${id}`) }),
      recursiveDelete: async (ref: { path: string }) => {
        if (typeof ref.path !== 'string') throw new TypeError('ref.path missing');
        for (const p of [ref.path, ...under(ref.path)]) docs.delete(p);
      },
    } as unknown as FirebaseFirestore.Firestore;

    const stores: OwnedStore[] = [{ collection: 'bogle_users', doc: 'uid' }];
    await eraseUserRecord('uid-minimal', db, stores, []);
    expect([...docs.keys()]).toEqual([]);
    expect(await findUserRecordRemnants(db, 'uid-minimal', stores)).toEqual([]);
  });

  it('records >= 1 log hit per adaptation logger module with zero caller PII tokens', async () => {
    loggedByModule.clear();

    const piiTokens = [
      'Sam Rivera',
      'sam.rivera@example.com',
      '555-0142',
      'uid-sam-rivera-555-0142',
      'Biscuit',
    ];
    const uid = 'uid-sam-rivera-555-0142';
    const { db } = createErasableFirestore({
      [`bogle_users/${uid}`]: {
        name: 'Sam Rivera',
        email: 'sam.rivera@example.com',
        phone: '555-0142',
        pet: 'Biscuit',
        minorHeld: false,
        activeCrisis: false,
      },
    });

    const obs: DelayedOutcomeObservation = {
      delayWindowDays: 14,
      activityCompletionRate: 0.85,
      bdiDriftReduction: 0.5,
      sleepHrvStability: 0.8,
      offlineSocialVitality: 0.75,
      bargeInRate: 0.05,
      selfRepairRate: 0.05,
      retractedByUserRate: 0.0,
    };
    const signal: EndpointingCallSignal = {
      prematureCutoffRate: 0.15,
      longWaitFrictionRate: 0.02,
      meanPauseMs: 1300,
      bargeInRate: 0.05,
      delayedRewardScore: 0.55,
    };
    const envOn = { STYLE_PROFILE_LEARNER: 'on', PER_CALLER_ENDPOINTING: 'on' };

    await runNightlyStyleLearnerForUser(
      uid,
      { observation: obs, endpointingSignal: signal, candidatePolicy: { directness: 0.7 } },
      { firestore: db, env: envOn }
    );
    evaluatePreActionClarification(createNeutralInteractionPolicy().uncertainty, 0);
    await writeStyleProfile(uid, createNeutralInteractionPolicy(), {
      firestore: db,
      env: envOn,
      writeEndpointing: true,
    });
    await resetCallerStyleProfile(uid, db, '2026-12-09T06:00:00.000Z');
    resolveCallerEndpointing(
      0.2,
      DEFAULT_ENDPOINTING_POLICY.pauseHold,
      DEFAULT_ENDPOINTING_POLICY,
      envOn
    );
    expect(() =>
      assertRewardPurity({ ...DEFAULT_DELAYED_REWARD_WEIGHTS, sessionDurationMs: 1 })
    ).toThrow(RewardPurityError);

    const requiredModules = [
      'delayed-outcome-reward',
      'pahf-loop',
      'endpointing-calibrator',
      'policy-profile',
      'id-tap-policy-learner',
      'style-profile',
      'turn-patience',
      'nightly-style-learner',
    ];

    for (const mod of requiredModules) {
      const hits = loggedByModule.get(mod) ?? [];
      expect(hits.length, `expected >= 1 log hit for module "${mod}"`).toBeGreaterThanOrEqual(1);
      const serialized = JSON.stringify(hits);
      for (const token of piiTokens) {
        expect(serialized, `PII token "${token}" leaked in module "${mod}"`).not.toContain(token);
      }
    }
  });
});
