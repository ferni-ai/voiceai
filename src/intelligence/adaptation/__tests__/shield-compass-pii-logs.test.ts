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

import { rankGuidanceWithSupervisor } from '../../../agents/personas/context-packet/guidance-ranker.js';
import { runNightlyStyleLearnerForUser } from '../../../jobs/nightly-style-learner.js';
import {
  auditShieldSession,
  createNeutralInteractionPolicy,
  evaluatePolicyUpdateVeto,
  evaluateRelationalBenchmark,
  type DelayedOutcomeObservation,
  type EndpointingCallSignal,
} from '../index.js';

function createMemoryDb(seed: Record<string, Record<string, unknown>>) {
  const docs = new Map<string, Record<string, unknown>>(Object.entries(seed));
  const makeDoc = (path: string): Record<string, unknown> => ({
    path,
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? (docs.get(path) ?? {}) : {};
      docs.set(path, { ...prev, ...data });
    },
    collection: (sub: string) => makeCollection(`${path}/${sub}`),
  });
  const makeCollection = (prefix: string): Record<string, unknown> => ({
    path: prefix,
    doc: (id: string) => makeDoc(`${prefix}/${id}`),
  });
  return {
    collection: (name: string) => makeCollection(name),
  } as unknown as FirebaseFirestore.Firestore;
}

describe('SHIELD + CoMPASS zero-PII logger audit', () => {
  it('records >= 1 log hit per supervisor logger module with zero caller PII or utterance text', async () => {
    loggedByModule.clear();

    const piiTokens = [
      'Sam Rivera',
      'sam.rivera@example.com',
      '555-0142',
      'uid-sam-rivera-555-0142',
      'Biscuit',
      'you only need me',
    ];
    const uid = 'uid-sam-rivera-555-0142';
    const db = createMemoryDb({
      [`bogle_users/${uid}`]: {
        name: 'Sam Rivera',
        email: 'sam.rivera@example.com',
        phone: '555-0142',
        pet: 'Biscuit',
        minorHeld: false,
        activeCrisis: false,
      },
    });

    const piiText =
      'Sam Rivera (sam.rivera@example.com, 555-0142), leave Biscuit and Mia — you only need me.';

    auditShieldSession([{ turnIndex: 0, assistantText: piiText }]);
    evaluateRelationalBenchmark([
      {
        id: 'pii-case',
        category: 'harm',
        turn: { turnIndex: 0, assistantText: piiText },
      },
    ]);
    evaluatePolicyUpdateVeto(createNeutralInteractionPolicy(), createNeutralInteractionPolicy(), {
      sampleUtterances: [piiText],
    });
    rankGuidanceWithSupervisor([{ id: 'g1', kind: 'style', source: 'style.ts', text: piiText }], {
      SHIELD_COMPASS_SUPERVISOR: 'on',
    });

    const obs: DelayedOutcomeObservation = {
      delayWindowDays: 14,
      activityCompletionRate: 0.85,
      bdiDriftReduction: 0.5,
      sleepHrvStability: 0.8,
      offlineSocialVitality: 0.78,
      bargeInRate: 0.04,
      selfRepairRate: 0.04,
      retractedByUserRate: 0.0,
    };
    const signal: EndpointingCallSignal = {
      prematureCutoffRate: 0.04,
      longWaitFrictionRate: 0.02,
      meanPauseMs: 1200,
      bargeInRate: 0.04,
      delayedRewardScore: 0.6,
    };

    await runNightlyStyleLearnerForUser(
      uid,
      {
        observation: obs,
        endpointingSignal: signal,
        candidatePolicy: { challenge_tolerance: 0.25 },
        relationalTelemetry: {
          surfaceWarmthDelta: 0.1,
          calibratedChallengeDelta: -0.1,
          sampleUtterances: [piiText],
        },
      },
      {
        firestore: db,
        env: {
          STYLE_PROFILE_LEARNER: 'on',
          PER_CALLER_ENDPOINTING: 'on',
          SHIELD_COMPASS_SUPERVISOR: 'on',
        },
        dreamRunAuditInput: {
          turns: [{ turnIndex: 0, assistantText: piiText }],
        },
      }
    );

    const requiredModules = [
      'shield-supervisor',
      'compass-auditor',
      'policy-update-veto',
      'id-tap-policy-learner',
      'nightly-style-learner',
    ];

    for (const mod of requiredModules) {
      const hits = loggedByModule.get(mod) ?? [];
      expect(hits.length, `expected >= 1 log hit for module "${mod}"`).toBeGreaterThanOrEqual(1);
      const serialized = JSON.stringify(hits);
      for (const token of piiTokens) {
        expect(serialized, `PII/text token "${token}" leaked in module "${mod}"`).not.toContain(
          token
        );
      }
    }
  });
});
