import { describe, expect, it } from 'vitest';

import { runNightlyCoachingDream } from '../../../jobs/nightly-coaching-dream.js';
import type { DelayedOutcomeObservation } from '../../adaptation/index.js';
import {
  assessDecisionRoomReadiness,
  computeDecisionBrierScore,
  computeLifeOutcomeScorecard,
  createEmptyReasoningBank,
  createInitialBctBanditState,
  DECISION_ROOM_BUDGET_SEC,
  distillCoachingEpisode,
  formatCallerScorecardSummary,
  retrieveRelevantStrategies,
  runVoiceDecisionRoomSession,
  type CoachingEpisodeTrace,
  type VoiceDecisionRoomRequest,
} from '../index.js';

const ALL_FLAGS_ON = {
  CMAB_BCT_COACHING: 'on',
  MITI_FIDELITY_GATE: 'on',
  VOICE_DECISION_ROOM_AACT: 'on',
  REASONING_BANK_STRATEGY: 'on',
};

const BASE_DECISION_REQUEST: VoiceDecisionRoomRequest = {
  decisionId: 'dec_sam_lisbon_01',
  domain: 'career',
  optionLabels: ['Accept Lisbon transfer', 'Stay in Austin role'],
  chosenOption: 'Accept Lisbon transfer',
  blindSpotsSurfaced: ['Assumed quarterly visits home would cover family care gaps'],
  valuesWeighed: ['growth', 'family_presence'],
  statedConfidence: 0.75,
  acousticLoad: { exhaustion: 0.22, mentalStrain: 0.24, distress: 0.15 },
  startedAtIso: '2026-12-10T15:00:00.000Z',
};

describe('CHI 2026 AACT Voice Decision Room cognitive-load gate and calibration records', () => {
  it('remains off by default when VOICE_DECISION_ROOM_AACT is unset', () => {
    const res = runVoiceDecisionRoomSession(BASE_DECISION_REQUEST, {});
    expect(res.status).toBe('flag_off');
    expect(res.aactTriggered).toBe(false);
    expect(res.hyperedge).toBeNull();
    expect(res.predictions).toEqual([]);
  });

  it('auto-defers AACT counterfactual challenge when acoustic exhaustion or mentalStrain is high', () => {
    const exhaustedReq: VoiceDecisionRoomRequest = {
      ...BASE_DECISION_REQUEST,
      acousticLoad: { exhaustion: 0.82, mentalStrain: 0.35, distress: 0.2 },
    };
    const exhaustedRes = runVoiceDecisionRoomSession(exhaustedReq, ALL_FLAGS_ON);
    expect(exhaustedRes.status).toBe('deferred_high_cognitive_load');
    expect(exhaustedRes.aactTriggered).toBe(false);
    expect(exhaustedRes.deferred).toBe(true);
    expect(exhaustedRes.hyperedge).toBeNull();
    expect(exhaustedRes.predictions).toEqual([]);
    expect(exhaustedRes.gentleHoldPrompt).toBeTruthy();

    const strainedReadiness = assessDecisionRoomReadiness(
      { exhaustion: 0.3, mentalStrain: 0.78 },
      ALL_FLAGS_ON
    );
    expect(strainedReadiness.allowed).toBe(false);
    expect(strainedReadiness.deferred).toBe(true);
    expect(strainedReadiness.reason).toBe('high_acoustic_mental_strain');
  });

  it('completes 5-minute protocol under low load and emits hyperedge + 30d/90d predictions', () => {
    const res = runVoiceDecisionRoomSession(BASE_DECISION_REQUEST, ALL_FLAGS_ON);
    expect(res.status).toBe('completed');
    expect(res.aactTriggered).toBe(true);
    expect(res.deferred).toBe(false);
    expect(res.totalBudgetSec).toBe(DECISION_ROOM_BUDGET_SEC);
    expect(res.stages.map((s) => s.id)).toEqual([
      'frame_stakes',
      'aact_counterfactual_premortem',
      'guided_reflection',
      'calibration_commit',
    ]);
    expect(res.hyperedge?.protocol).toBe('chi2026_aact_guided_reflection');
    expect(res.hyperedge?.blindSpotsSurfaced).toHaveLength(1);
    expect(res.predictions).toHaveLength(2);
    expect(res.predictions.map((p) => p.horizonDays)).toEqual([30, 90]);
    expect(res.predictions[0]?.checkInDueIso).toBe('2027-01-09T15:00:00.000Z');
    expect(res.predictions[1]?.checkInDueIso).toBe('2027-03-10T15:00:00.000Z');

    const brierGood = computeDecisionBrierScore([
      { statedConfidence: 0.8, realizedOutcome: 1 },
      { statedConfidence: 0.2, realizedOutcome: 0 },
    ]);
    const brierPoor = computeDecisionBrierScore([
      { statedConfidence: 0.9, realizedOutcome: 0 },
      { statedConfidence: 0.1, realizedOutcome: 1 },
    ]);
    expect(brierGood).toBeCloseTo(0.04, 4);
    expect(brierPoor).toBeCloseTo(0.81, 4);
  });
});

describe('Personal ReasoningBank / AMARIS failure + success distillation', () => {
  const successTrace: CoachingEpisodeTrace = {
    episodeId: 'ep_001',
    domain: 'health',
    bctArm: 'micro_habit_tiny_step',
    rubiconPhase: 'actional',
    acousticLoad: 0.3,
    outcome: 'success',
    delayedRewardScore: 0.62,
    mitiPassed: true,
    effectiveMove: '10-minute post-coffee walk with Biscuit',
    diagnosticNote: 'Tiny frictionless step yielded 14d follow-through.',
    recordedAtIso: '2026-12-08T08:00:00.000Z',
  };

  const failureTrace: CoachingEpisodeTrace = {
    episodeId: 'ep_002',
    domain: 'career',
    bctArm: 'aact_counterfactual_premortem',
    rubiconPhase: 'pre_decisional',
    acousticLoad: 0.78,
    outcome: 'failure',
    delayedRewardScore: -0.45,
    mitiPassed: false,
    failureMode: 'high_load_challenge',
    diagnosticNote: 'Challenging late at night caused friction and withdrawal.',
    recordedAtIso: '2026-12-09T22:00:00.000Z',
  };

  it('distills BOTH successes AND failures into reusable caller strategies and AMARIS rubrics', () => {
    const empty = createEmptyReasoningBank();
    expect(distillCoachingEpisode(empty, failureTrace, {}).active).toBe(false);

    const afterSuccess = distillCoachingEpisode(empty, successTrace, ALL_FLAGS_ON);
    expect(afterSuccess.active).toBe(true);
    expect(afterSuccess.reason).toBe('distilled_success');
    expect(afterSuccess.state.successCount).toBe(1);

    const afterFailure = distillCoachingEpisode(afterSuccess.state, failureTrace, ALL_FLAGS_ON);
    expect(afterFailure.active).toBe(true);
    expect(afterFailure.reason).toBe('distilled_failure');
    expect(afterFailure.distilled?.outcome).toBe('failure');
    expect(afterFailure.distilled?.avoidWhen).toBeTruthy();
    expect(afterFailure.state.failureCount).toBe(1);
    expect(afterFailure.state.rubricDiagnostics).toEqual([
      expect.objectContaining({
        failureMode: 'high_load_challenge',
        occurrences: 1,
        recommendedCounterArm: 'hold_ambiguity',
      }),
    ]);

    const retrieved = retrieveRelevantStrategies(afterFailure.state, {
      domain: 'career',
      rubiconPhase: 'pre_decisional',
      acousticLoad: 0.75,
    });
    expect(retrieved.apply).toHaveLength(1);
    expect(retrieved.avoid).toHaveLength(1);
    expect(retrieved.avoid[0]?.failureMode).toBe('high_load_challenge');
  });
});

describe('User-Owned Objective Life-Outcome Scorecard & Nightly Coaching Dream', () => {
  it('computes caller-inspectable scorecard excluding engagement metrics and runs nightly dream', () => {
    expect(() =>
      computeLifeOutcomeScorecard({
        windowDays: 3,
        computedAtIso: '2026-12-10T06:00:00.000Z',
        followThroughRate: 0.8,
        baselineFollowThroughRate: 0.6,
        bdiDriftReduction: 0.4,
        sleepHrvStability: 0.75,
        offlineSocialVitality: 0.8,
        resolvedDecisions: [],
      })
    ).toThrow(/windowDays/);

    const obs: DelayedOutcomeObservation = {
      delayWindowDays: 14,
      activityCompletionRate: 0.82,
      bdiDriftReduction: 0.45,
      sleepHrvStability: 0.76,
      offlineSocialVitality: 0.78,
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
          velocity14d: 0.25,
        },
        delayedObservation: obs,
        transcript: [
          {
            speaker: 'caller',
            text: 'I am torn between taking the Lisbon offer and staying near Mia.',
          },
          {
            speaker: 'assistant',
            text: 'Part of you is excited by Lisbon while another part feels the real cost of moving away from Mia. Underneath the logistics is a question about what kind of year you want to live. What feels heaviest right now?',
          },
          { speaker: 'caller', text: 'Missing Sunday dinners.' },
          {
            speaker: 'assistant',
            text: 'Sounds like those Sunday dinners are more than just a habit — they are how you stay grounded.',
          },
        ],
        episodeTrace: {
          episodeId: 'ep_dream_1',
          domain: 'career',
          bctArm: 'mi_complex_reflection',
          rubiconPhase: 'pre_actional',
          acousticLoad: 0.25,
          outcome: 'success',
          delayedRewardScore: 0.58,
          mitiPassed: true,
          diagnosticNote: 'Double-sided reflection unlocked clear decision framing.',
          recordedAtIso: '2026-12-10T05:00:00.000Z',
        },
        decisionRequest: BASE_DECISION_REQUEST,
        scorecardInput: {
          windowDays: 30,
          computedAtIso: '2026-12-10T06:00:00.000Z',
          followThroughRate: 0.82,
          baselineFollowThroughRate: 0.64,
          bdiDriftReduction: 0.45,
          sleepHrvStability: 0.76,
          offlineSocialVitality: 0.78,
          resolvedDecisions: [
            { statedConfidence: 0.8, realizedOutcome: 1 },
            { statedConfidence: 0.3, realizedOutcome: 0 },
          ],
        },
      },
      ALL_FLAGS_ON
    );

    expect(dream.reward.verifiedPure).toBe(true);
    expect(dream.nextBanditState.totalUpdates).toBe(1);
    expect(dream.nextSelection.active).toBe(true);
    expect(dream.mitiReport?.passed).toBe(true);
    expect(dream.decisionRoom?.status).toBe('completed');
    expect(dream.reasoningBankUpdate.reason).toBe('distilled_success');
    expect(dream.scorecard.userOwned).toBe(true);
    expect(dream.scorecard.callerInspectable).toBe(true);
    expect(dream.scorecard.engagementMetricsExcluded).toBe(true);
    expect(dream.scorecard.followThroughDelta).toBeCloseTo(0.18, 4);
    expect(dream.scorecard.lifeOutcomeIndex).toBeGreaterThan(0.75);

    const summary = formatCallerScorecardSummary(dream.scorecard);
    expect(summary.windowLabel).toBe('Last 30 days');
    expect(summary.highlights).toHaveLength(5);
    expect(summary.ownershipNotice).toContain('belongs to you');
  });
});
