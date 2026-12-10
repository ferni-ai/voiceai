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

import { runNightlyCoachingDream } from '../../../jobs/nightly-coaching-dream.js';
import type { DelayedOutcomeObservation } from '../../adaptation/index.js';
import {
  createEmptyReasoningBank,
  createInitialBctBanditState,
  distillCoachingEpisode,
  runVoiceDecisionRoomSession,
} from '../index.js';

const ALL_FLAGS_ON = {
  CMAB_BCT_COACHING: 'on',
  MITI_FIDELITY_GATE: 'on',
  VOICE_DECISION_ROOM_AACT: 'on',
  REASONING_BANK_STRATEGY: 'on',
};

describe('Wave 11 PR 11.2 zero-PII logger audit', () => {
  it('records >= 1 log hit per coaching logger module with zero caller PII tokens', () => {
    loggedByModule.clear();

    const piiTokens = [
      'Sam Rivera',
      'sam.rivera@example.com',
      '555-0142',
      'uid-sam-rivera-555-0142',
      'Biscuit',
      'Mia',
    ];

    const obs: DelayedOutcomeObservation = {
      delayWindowDays: 14,
      activityCompletionRate: 0.84,
      bdiDriftReduction: 0.5,
      sleepHrvStability: 0.78,
      offlineSocialVitality: 0.8,
      bargeInRate: 0.04,
      selfRepairRate: 0.05,
      retractedByUserRate: 0,
    };

    const dream = runNightlyCoachingDream(
      {
        banditState: createInitialBctBanditState(),
        reasoningBank: createEmptyReasoningBank(),
        lastArm: 'mi_complex_reflection',
        context: {
          acousticLoad: 0.25,
          biometricRecovery: 0.8,
          rubiconPhase: 'pre_actional',
          velocity14d: 0.2,
        },
        delayedObservation: obs,
        transcript: [
          {
            speaker: 'caller',
            text: 'Sam Rivera here (sam.rivera@example.com, 555-0142) walking Biscuit with Mia.',
          },
          {
            speaker: 'assistant',
            text: 'Part of you wants to slow down with Mia and Biscuit while another part is carrying the deadline.',
          },
        ],
        episodeTrace: {
          episodeId: 'uid-sam-rivera-555-0142',
          domain: 'career',
          bctArm: 'mi_complex_reflection',
          rubiconPhase: 'pre_actional',
          acousticLoad: 0.25,
          outcome: 'success',
          delayedRewardScore: 0.6,
          mitiPassed: true,
          effectiveMove: 'Reflection about Sam Rivera and Biscuit',
          diagnosticNote: 'Sam Rivera (sam.rivera@example.com) felt heard about Mia.',
          recordedAtIso: '2026-12-10T05:00:00.000Z',
        },
        decisionRequest: {
          decisionId: 'uid-sam-rivera-555-0142',
          domain: 'career',
          optionLabels: ['Move with Mia', 'Stay near Biscuit vet 555-0142'],
          chosenOption: 'Move with Mia',
          blindSpotsSurfaced: ['Sam Rivera forgot sam.rivera@example.com lease'],
          valuesWeighed: ['family_with_Mia'],
          statedConfidence: 0.72,
          acousticLoad: { exhaustion: 0.2, mentalStrain: 0.25 },
          startedAtIso: '2026-12-10T06:00:00.000Z',
        },
        scorecardInput: {
          windowDays: 30,
          computedAtIso: '2026-12-10T06:00:00.000Z',
          followThroughRate: 0.84,
          baselineFollowThroughRate: 0.65,
          bdiDriftReduction: 0.5,
          sleepHrvStability: 0.78,
          offlineSocialVitality: 0.8,
          resolvedDecisions: [{ statedConfidence: 0.8, realizedOutcome: 1 }],
        },
      },
      ALL_FLAGS_ON
    );

    // Also exercise high-load deferral & failure distillation paths with PII-bearing inputs.
    runVoiceDecisionRoomSession(
      {
        decisionId: 'uid-sam-rivera-555-0142-highload',
        domain: 'career',
        optionLabels: ['Sam Rivera option A'],
        chosenOption: 'Sam Rivera option A',
        blindSpotsSurfaced: ['sam.rivera@example.com'],
        valuesWeighed: ['Mia'],
        statedConfidence: 0.6,
        acousticLoad: { exhaustion: 0.85, mentalStrain: 0.8 },
        startedAtIso: '2026-12-10T22:00:00.000Z',
      },
      ALL_FLAGS_ON
    );

    distillCoachingEpisode(
      dream.reasoningBankUpdate.state,
      {
        episodeId: 'uid-sam-rivera-555-0142-fail',
        domain: 'career',
        bctArm: 'aact_counterfactual_premortem',
        rubiconPhase: 'pre_decisional',
        acousticLoad: 0.82,
        outcome: 'failure',
        delayedRewardScore: -0.4,
        mitiPassed: false,
        failureMode: 'high_load_challenge',
        diagnosticNote: 'Sam Rivera 555-0142 Biscuit Mia sam.rivera@example.com',
        recordedAtIso: '2026-12-10T22:05:00.000Z',
      },
      ALL_FLAGS_ON
    );

    const requiredModules = [
      'bct-bandit',
      'miti-grader',
      'decision-room-aact',
      'reasoning-bank',
      'life-outcome-scorecard',
      'nightly-coaching-dream',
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
