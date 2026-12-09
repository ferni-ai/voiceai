/**
 * Static purity & per-module module-load logger spy privacy tests for PR 5.2 (`src/intelligence/reasoning/`).
 *
 * Verifies:
 * 1. Zero `@google-cloud/firestore`, `firebase-admin`, or `h-uman` references across all non-test modules.
 * 2. Every non-test module under `src/intelligence/reasoning/` is `<= 300` lines.
 * 3. Per-module module-load logger spy snapshot (captured BEFORE Vitest `clearMocks` runs) proves
 *    all 4 logger-bearing modules register and emit `>= 1` log call with ZERO PII sentinel leakage.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam.rivera@example.com).
 */

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

interface LoggerSpy {
  readonly module: string;
  readonly debug: ReturnType<typeof vi.fn>;
  readonly info: ReturnType<typeof vi.fn>;
  readonly warn: ReturnType<typeof vi.fn>;
  readonly error: ReturnType<typeof vi.fn>;
}

const capturedLoggers = vi.hoisted(() => {
  const instances: LoggerSpy[] = [];
  const createLoggerSpy = vi.fn((opts?: { module?: string } | string) => {
    const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
    const inst: LoggerSpy = {
      module: mod,
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    instances.push(inst);
    return inst;
  });
  return { instances, createLoggerSpy };
});

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: capturedLoggers.createLoggerSpy,
}));

import {
  createInitialCoachingState,
  detectBdiDrift,
  emitCoachingGuidance,
  evaluateEpistemicCuriosity,
  simulateCounterfactual,
  updateCoachingState,
} from '../index.js';

// Snapshot taken at module load time BEFORE Vitest's clearMocks wipes createLoggerSpy calls.
const MODULE_LOAD_LOGGER_SNAPSHOT = {
  createLoggerCallCount: capturedLoggers.createLoggerSpy.mock.calls.length,
  registeredModules: capturedLoggers.instances.map((l) => l.module),
  instances: [...capturedLoggers.instances],
};

const PII_SENTINELS = [
  'Sam Rivera',
  'Mia',
  'Biscuit',
  '555-0142',
  'sam.rivera@example.com',
  'I feel completely trapped in my job',
];

const REASONING_DIR = dirname(dirname(fileURLToPath(import.meta.url)));

describe('PR 5.2 reasoning purity & per-module zero-PII logging', () => {
  it('enforces zero Firestore imports, zero h-uman references, and <= 300 lines across all reasoning modules', () => {
    const files = readdirSync(REASONING_DIR).filter(
      (f) => f.endsWith('.ts') && !f.endsWith('.test.ts')
    );
    expect(files.length).toBeGreaterThanOrEqual(6);

    for (const file of files) {
      const content = readFileSync(join(REASONING_DIR, file), 'utf8');
      const lines = content.split('\n').length;
      expect(lines, `${file} exceeds 300 lines (${lines})`).toBeLessThanOrEqual(300);
      expect(content, `${file} must not import Firestore`).not.toMatch(
        /@google-cloud\/firestore|firebase-admin/
      );
      expect(content, `${file} must not reference h-uman`).not.toMatch(/h-uman/i);
    }
  });

  it('captures >= 1 spy hit per logger-bearing module with zero PII leakage', () => {
    const expectedModules = [
      'reasoning-causal',
      'reasoning-bdi-drift',
      'reasoning-cst',
      'reasoning-curiosity',
    ];
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.createLoggerCallCount).toBeGreaterThanOrEqual(
      expectedModules.length
    );
    for (const mod of expectedModules) {
      expect(MODULE_LOAD_LOGGER_SNAPSHOT.registeredModules).toContain(mod);
    }

    const env = { ONTOLOGY_CAUSAL_BDI: 'on', COACHING_STATE_TRACKER: 'on', ACTIVE_CURIOSITY: 'on' };
    const now = '2026-12-09T15:00:00.000Z';
    const temporal = {
      validFrom: '2026-11-01T00:00:00.000Z',
      validTo: null,
      eventDate: '2026-12-01',
      recordedAt: '2026-12-01T10:00:00.000Z',
      supersededAt: null,
      lastConfirmedAt: '2026-12-01T10:00:00.000Z',
      callerTimeZone: 'America/New_York',
      temporalCertainty: 'exact' as const,
    };
    const belief = {
      mean: 0.9,
      variance: 0.04,
      observationCount: 3,
      calibrationBucket: 'direct_confirmed' as const,
    };

    const hyperedgeWithPii = {
      id: 'hyp_pii_1',
      trigger: 'late_work_Sam Rivera',
      summary:
        'Sam Rivera missed dinner with Mia and Biscuit walk (555-0142, sam.rivera@example.com) — I feel completely trapped in my job',
      roles: [
        { role: 'cause', entityId: 'ent_sleep' },
        { role: 'outcome', entityId: 'ent_energy' },
        { role: 'affected_goal', entityId: 'ent_goal_1' },
      ],
      temporal,
      lifecycle: 'happened' as const,
      affect: { primaryEmotion: 'tired', valence: -0.7, intensity: 0.8 },
      evidenceClaimIds: ['clm_hyp_1'],
      belief,
      sensitivity: 'ordinary' as const,
      forgottenAt: null,
    };

    simulateCounterfactual({
      sourceEntityId: 'ent_sleep',
      delta: 0.6,
      edges: [
        {
          id: 'edg_1',
          sourceId: 'ent_sleep',
          targetId: 'ent_energy',
          predicate: 'causes',
          views: ['causal'],
          strength: 0.85,
          valence: 0.5,
          belief,
          temporal,
          causalMeta: {
            mechanism:
              'Sam Rivera late work with Mia and Biscuit (555-0142, sam.rivera@example.com)',
            lagHours: 12,
            modifiableByCaller: true,
            evidenceCount: 2,
          },
          supportingClaimIds: ['clm_1'],
          sensitivity: 'ordinary',
          forgottenAt: null,
        },
      ],
      hyperedges: [hyperedgeWithPii],
      nowIso: now,
      env,
    });

    detectBdiDrift({
      desires: [
        {
          entityId: 'ent_goal_1',
          kind: 'goal',
          priority: 0.9,
          claimIds: ['clm_desire_1'],
          belief,
          temporal,
          sensitivity: 'ordinary',
          forgottenAt: null,
        },
      ],
      actions: [
        {
          claimId: 'clm_obs_1',
          targetDesireEntityId: 'ent_goal_1',
          outcome: 'conflicting',
          observedAt: '2026-12-07T10:00:00.000Z',
          belief,
          forgottenAt: null,
        },
      ],
      edges: [
        {
          id: 'edg_conflict',
          sourceId: 'ent_act_1',
          targetId: 'ent_goal_1',
          predicate: 'conflicts_with',
          views: ['causal'],
          strength: 0.9,
          valence: -0.8,
          belief,
          temporal,
          causalMeta: {
            mechanism: 'Sam Rivera missed dinner with Mia (555-0142, sam.rivera@example.com)',
            lagHours: 4,
            modifiableByCaller: true,
            evidenceCount: 2,
          },
          supportingClaimIds: ['clm_2'],
          sensitivity: 'ordinary',
          forgottenAt: null,
        },
      ],
      hyperedges: [hyperedgeWithPii],
      nowIso: now,
      env,
    });

    const s1 = updateCoachingState(
      createInitialCoachingState('sess_privacy_01'),
      {
        hedging: { elevated: true, confidence: 0.8 },
        voiceTextMismatch: {
          hasMismatch: true,
          confidence: 0.72,
          type: 'masked_distress_Mia_sam.rivera@example.com',
        },
        offeredStrategyId: 'plan_Sam Rivera_Biscuit_555-0142_I feel completely trapped in my job',
        callerOpenness: 0.7,
      },
      env
    );
    emitCoachingGuidance(s1, undefined, env);

    evaluateEpistemicCuriosity({
      candidates: [
        {
          targetId: 'ent_pet',
          kind: 'stale_or_uncertain_entity',
          salience: 0.85,
          variance: 0.2,
          missingSlotRatio: 0.5,
          ambiguityOrDrift: 0.4,
          lastConfirmedAt: '2026-11-01T10:00:00.000Z',
          sensitivity: 'ordinary',
          forgottenAt: null,
          gentleQuestion:
            'How is Biscuit doing with Sam Rivera and Mia (555-0142, sam.rivera@example.com) — I feel completely trapped in my job?',
        },
      ],
      coachingState: {
        receptivity: 0.85,
        resistance: 0.1,
        turnsSinceLastQuestion: 5,
        safetySuppressed: false,
      },
      questionsAskedThisCall: 0,
      nowIso: now,
      env,
    });

    for (const mod of expectedModules) {
      const inst = MODULE_LOAD_LOGGER_SNAPSHOT.instances.find((l) => l.module === mod);
      expect(inst, `Missing logger instance for ${mod}`).toBeDefined();
      const allCalls = [
        ...inst!.debug.mock.calls,
        ...inst!.info.mock.calls,
        ...inst!.warn.mock.calls,
        ...inst!.error.mock.calls,
      ];
      expect(allCalls.length, `Expected >= 1 log call for ${mod}`).toBeGreaterThanOrEqual(1);
      const serialized = JSON.stringify(allCalls);
      for (const sentinel of PII_SENTINELS) {
        expect(serialized, `PII sentinel "${sentinel}" leaked in ${mod}`).not.toContain(sentinel);
      }
    }
  });
});
