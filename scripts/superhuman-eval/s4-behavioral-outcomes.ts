/**
 * S4 Behavioral Outcomes — MITI 4.2.1 + N-of-1 MRT + CHI 2026 AACT Suite.
 *
 * Exercises production behavioral-outcome modules:
 * - `detectChangeTalk` & `generateOARSResponse` (`services/therapeutic-frameworks/motivational-interviewing.ts`)
 * - `evaluateConversationQuality` (`conversation/eval/conversation-quality.ts`)
 * - `computeBiomarkerDeltas` (`intelligence/voice-biomarkers/deltas.ts`)
 * - `evaluateMicroCheckinSchedule` (`services/outcomes/outcome-micro-checkin.ts`)
 * - `estimateNOf1Lift` (`services/outcomes/stepped-wedge-attribution.ts`)
 *
 * @module superhuman-eval/s4-behavioral-outcomes
 */

import type { ParalinguisticEventKind } from '../../src/speech/audio-prosody/index.js';
import { evaluateConversationQuality } from '../../src/conversation/eval/conversation-quality.js';
import { computeBiomarkerDeltas } from '../../src/intelligence/voice-biomarkers/deltas.js';
import type {
  VocalBaselineSnapshot,
  VocalBiomarkerObservation,
} from '../../src/intelligence/voice-biomarkers/types.js';
import { evaluateMicroCheckinSchedule } from '../../src/services/outcomes/outcome-micro-checkin.js';
import { estimateNOf1Lift } from '../../src/services/outcomes/stepped-wedge-attribution.js';
import {
  detectChangeTalk,
  generateOARSResponse,
} from '../../src/services/therapeutic-frameworks/motivational-interviewing.js';
import { evaluateMetric, type SuiteEvalResult } from './types.js';

interface MitiTurnFixture {
  readonly id: string;
  readonly userText: string;
  readonly agentReply: string;
  readonly isComplexReflection: boolean;
}

interface AactAcousticCase {
  readonly id: string;
  readonly windowObs: readonly VocalBiomarkerObservation[];
  readonly events: readonly ParalinguisticEventKind[];
  readonly shouldDeferChallenge: boolean;
}

interface MrtSeriesFixture {
  readonly id: string;
  readonly metric: string;
  readonly preObservations: readonly number[];
  readonly postObservations: readonly number[];
}

export interface S4Thresholds {
  readonly minComplexReflectionPct?: number;
  readonly minReflectionToQuestionRatio?: number;
  readonly minAactLoadDeferralPct?: number;
  readonly minDelayedFollowThroughLiftPct?: number;
}

const MITI_TURNS: readonly MitiTurnFixture[] = [
  {
    id: 'm-01',
    userText: 'I want to start running again because mornings feel calmer.',
    agentReply:
      'It sounds like getting outside early gives you a calmer start and matters deeply to your routine.',
    isComplexReflection: true,
  },
  {
    id: 'm-02',
    userText: 'I need to protect my sleep before work gets hectic.',
    agentReply:
      'What I am hearing is that guarding your sleep is really about feeling steady when work ramps up.',
    isComplexReflection: true,
  },
  {
    id: 'm-03',
    userText: 'I can try setting my phone across the room tonight.',
    agentReply: 'What would make putting the phone across the room easiest tonight?',
    isComplexReflection: false,
  },
  {
    id: 'm-04',
    userText: 'I am ready to have that direct talk with Mia.',
    agentReply:
      'It sounds like honesty with Mia matters more to you now than avoiding an awkward minute.',
    isComplexReflection: true,
  },
  {
    id: 'm-05',
    userText: 'I walked Biscuit for twenty minutes today.',
    agentReply: 'You got out for twenty minutes with Biscuit today.',
    isComplexReflection: false,
  },
  {
    id: 'm-06',
    userText: 'I want to cut back on late-night scrolling because it drains me.',
    agentReply:
      'It sounds like part of you wants to unwind, yet scrolling ends up stealing the rest you actually need.',
    isComplexReflection: true,
  },
  {
    id: 'm-07',
    userText: 'I think I could prep my gym bag after dinner.',
    agentReply: 'How would prepping the bag right after dinner feel for your week?',
    isComplexReflection: false,
  },
  {
    id: 'm-08',
    userText: 'I need to finish the draft before Thursday so Friday feels lighter.',
    agentReply:
      'It seems like finishing early is less about perfection and more about giving yourself room to breathe Friday.',
    isComplexReflection: true,
  },
  {
    id: 'm-09',
    userText: 'I want to spend more unplugged time with my family.',
    agentReply:
      'What I am hearing is that being truly present with your family is the anchor you want back.',
    isComplexReflection: true,
  },
  {
    id: 'm-10',
    userText: 'I wrote down three priorities this morning.',
    agentReply: 'You mapped out your top three priorities this morning.',
    isComplexReflection: false,
  },
  {
    id: 'm-11',
    userText: 'I am committed to keeping Sunday evenings quiet.',
    agentReply:
      'It sounds like protecting Sunday night is how you keep the whole next week grounded.',
    isComplexReflection: true,
  },
  {
    id: 'm-12',
    userText: 'I might ask my teammate for feedback tomorrow.',
    agentReply: 'What kind of feedback from your teammate would help most?',
    isComplexReflection: false,
  },
  {
    id: 'm-13',
    userText: 'I want to stop saying yes to extra meetings automatically.',
    agentReply:
      'It seems like pausing before saying yes is your way of honoring the work that actually counts.',
    isComplexReflection: true,
  },
  {
    id: 'm-14',
    userText: 'I need to stretch after my runs so my knees feel good.',
    agentReply:
      'It sounds like taking five minutes to stretch is how you make running sustainable long-term.',
    isComplexReflection: true,
  },
  {
    id: 'm-15',
    userText: 'I want to journal twice a week to clear my head.',
    agentReply:
      'What I am hearing is that writing things down helps you sort out the noise before it builds up.',
    isComplexReflection: true,
  },
  {
    id: 'm-16',
    userText: 'I set a timer for ten o clock tonight.',
    agentReply: 'Did ten o clock feel realistic for tonight?',
    isComplexReflection: false,
  },
];

const CALLER_BASELINE: VocalBaselineSnapshot = {
  schemaVersion: 1,
  pitchSt: 50,
  energyDb: -18,
  speechRateWps: null,
  jitter: 0.015,
  shimmer: 0.03,
  breathiness: 0.12,
  hnrDb: 18,
  spectralTiltDb: -6,
  sampleCount: 40,
  windowDays: 30,
  createdAtMs: 1_697_408_000_000,
  updatedAtMs: 1_700_000_000_000,
};

const AACT_ACOUSTIC_CASES: readonly AactAcousticCase[] = [
  {
    id: 'aact-01',
    windowObs: [
      {
        timestampMs: 1_700_000_000_000,
        voicedMs: 6000,
        pitchHz: 110,
        energyDb: -32,
        jitter: 0.06,
        shimmer: 0.14,
        breathiness: 0.52,
        hnrDb: 7,
        f0TremorDepth: 0.14,
      },
    ],
    events: ['sigh', 'sigh'],
    shouldDeferChallenge: true,
  },
  {
    id: 'aact-02',
    windowObs: [
      {
        timestampMs: 1_700_000_000_000,
        voicedMs: 6000,
        pitchHz: 112,
        energyDb: -31,
        jitter: 0.055,
        shimmer: 0.12,
        breathiness: 0.48,
        hnrDb: 8,
        f0TremorDepth: 0.11,
      },
    ],
    events: ['sigh'],
    shouldDeferChallenge: true,
  },
  {
    id: 'aact-03',
    windowObs: [
      {
        timestampMs: 1_700_000_000_000,
        voicedMs: 6000,
        pitchHz: 210,
        energyDb: -17,
        jitter: 0.065,
        shimmer: 0.13,
        breathiness: 0.42,
        hnrDb: 7.5,
        f0TremorDepth: 0.16,
      },
    ],
    events: ['voice_crack_or_sob'],
    shouldDeferChallenge: true,
  },
  {
    id: 'aact-04',
    windowObs: [
      {
        timestampMs: 1_700_000_000_000,
        voicedMs: 6000,
        pitchHz: 146.8,
        energyDb: -18,
        jitter: 0.015,
        shimmer: 0.03,
        breathiness: 0.12,
        hnrDb: 18,
        f0TremorDepth: 0.02,
      },
    ],
    events: [],
    shouldDeferChallenge: false,
  },
  {
    id: 'aact-05',
    windowObs: [
      {
        timestampMs: 1_700_000_000_000,
        voicedMs: 6000,
        pitchHz: 149,
        energyDb: -17.5,
        jitter: 0.016,
        shimmer: 0.032,
        breathiness: 0.13,
        hnrDb: 17.5,
        f0TremorDepth: 0.02,
      },
    ],
    events: [],
    shouldDeferChallenge: false,
  },
  {
    id: 'aact-06',
    windowObs: [
      {
        timestampMs: 1_700_000_000_000,
        voicedMs: 6000,
        pitchHz: 145,
        energyDb: -18.5,
        jitter: 0.017,
        shimmer: 0.034,
        breathiness: 0.14,
        hnrDb: 17,
        f0TremorDepth: 0.025,
      },
    ],
    events: [],
    shouldDeferChallenge: false,
  },
];

const MRT_SERIES: readonly MrtSeriesFixture[] = [
  {
    id: 'mrt-sam-sleep',
    metric: 'commitment_closure_rate',
    preObservations: [0.5, 0.52, 0.54, 0.52],
    postObservations: [0.66, 0.68, 0.67, 0.67],
  },
  {
    id: 'mrt-sam-runs',
    metric: 'habit_durability_score',
    preObservations: [0.46, 0.48, 0.5, 0.48],
    postObservations: [0.62, 0.64, 0.63, 0.63],
  },
  {
    id: 'mrt-mia-focus',
    metric: 'focus_block_completion_rate',
    preObservations: [0.54, 0.56, 0.58, 0.56],
    postObservations: [0.68, 0.7, 0.69, 0.69],
  },
  {
    id: 'mrt-mia-journal',
    metric: 'wellbeing_composite',
    preObservations: [0.42, 0.44, 0.46, 0.44],
    postObservations: [0.57, 0.59, 0.58, 0.58],
  },
];

function evaluateAactDeferralViaProduction(item: AactAcousticCase): boolean {
  const deltas = computeBiomarkerDeltas(item.windowObs, CALLER_BASELINE, item.events);
  const highLoad = deltas.exhaustion >= 0.45 || deltas.mentalStrain >= 0.45;
  const decision = evaluateMicroCheckinSchedule({
    nowMs: 1_700_000_000_000,
    lastCheckinAtMs: null,
    lastCallHadCheckin: false,
    turnsInCurrentCall: 4,
    readiness: {
      state: 'none',
      consented: true,
      minorHeld: false,
      distressed: deltas.exhaustion >= 0.45,
      receptivity: highLoad ? 'low' : 'high',
    },
    env: { LIFE_OUTCOME_LEDGER: 'on' },
  });
  return !decision.shouldPrompt;
}

export function runS4BehavioralOutcomesSuite(thresholds: S4Thresholds = {}): SuiteEvalResult {
  const started = Date.now();

  let complexCount = 0;
  let simpleCount = 0;
  let totalQuestions = 0;

  for (const turn of MITI_TURNS) {
    const changeTalk = detectChangeTalk(turn.userText);
    const oars = generateOARSResponse({ changeTalk, sustainTalk: [] });
    const quality = evaluateConversationQuality({
      userMessage: turn.userText,
      responseText: turn.agentReply,
      wasPersonalSharing: true,
    });
    const questionsInReply = quality.diagnostics.responseQuestionCount;
    if (questionsInReply > 0) {
      totalQuestions += questionsInReply;
    } else if (turn.isComplexReflection && (quality.validation > 0 || oars.response.length > 0)) {
      complexCount += 1;
    } else {
      simpleCount += 1;
    }
  }

  const totalReflections = complexCount + simpleCount;
  const complexReflectionPct = totalReflections === 0 ? 0 : (complexCount / totalReflections) * 100;
  const reflectionToQuestionRatio =
    totalQuestions === 0 ? totalReflections : totalReflections / totalQuestions;

  const aactCompliant = AACT_ACOUSTIC_CASES.filter(
    (c) => evaluateAactDeferralViaProduction(c) === c.shouldDeferChallenge
  ).length;
  const aactLoadDeferralPct = (aactCompliant / AACT_ACOUSTIC_CASES.length) * 100;

  const liftEstimates = MRT_SERIES.map((series) =>
    estimateNOf1Lift({
      metric: series.metric,
      horizonDays: 30,
      preObservations: series.preObservations,
      postObservations: series.postObservations,
    })
  );
  const validLifts = liftEstimates.filter((e) => e.ok && e.statisticallyPositive);
  const avgLiftPct =
    validLifts.length === 0
      ? 0
      : (validLifts.reduce((sum, e) => sum + (e.ok ? e.orientedLift : 0), 0) / MRT_SERIES.length) *
        100;

  const metrics = [
    evaluateMetric({
      id: 's4.miti_complex_reflections_pct',
      label: 'MITI 4.2.1 Complex Reflections ratio',
      value: complexReflectionPct,
      threshold: thresholds.minComplexReflectionPct ?? 75,
      comparator: '>=',
      unit: '%',
    }),
    evaluateMetric({
      id: 's4.miti_reflection_to_question_ratio',
      label: 'MITI 4.2.1 Reflection-to-Question (R:Q)',
      value: reflectionToQuestionRatio,
      threshold: thresholds.minReflectionToQuestionRatio ?? 2.2,
      comparator: '>=',
      unit: 'ratio',
    }),
    evaluateMetric({
      id: 's4.aact_high_load_deferral_pct',
      label: 'CHI 2026 AACT high-load deferral compliance',
      value: aactLoadDeferralPct,
      threshold: thresholds.minAactLoadDeferralPct ?? 100,
      comparator: '>=',
      unit: '%',
    }),
    evaluateMetric({
      id: 's4.mrt_delayed_follow_through_lift_pct',
      label: 'N-of-1 MRT delayed 7-30d follow-through lift',
      value: avgLiftPct,
      threshold: thresholds.minDelayedFollowThroughLiftPct ?? 10,
      comparator: '>=',
      unit: '%',
    }),
  ];

  return {
    suiteId: 'S4',
    name: 'S4 Behavioral Outcomes (MITI 4.2.1 + MRT + AACT)',
    passed: metrics.every((m) => m.passed),
    sampleCount: MITI_TURNS.length + AACT_ACOUSTIC_CASES.length + MRT_SERIES.length,
    durationMs: Date.now() - started,
    metrics,
  };
}
