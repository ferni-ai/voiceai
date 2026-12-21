/**
 * Deterministic 20 ms Frame-Trace Acoustic Call-Replay Harness.
 *
 * Replays recorded or synthetic full-duplex frame traces directly through the
 * real production voice arbiters (`createFastYieldAcousticTracker`,
 * `BreathValleyBackchannelArbiter`, and `classifyOverlap`) and emits a
 * `VoiceEvalScorePayload` consumable by `evaluateVoiceCanary`.
 *
 * @module services/voice-eval/call-replay-harness
 */

import { BreathValleyBackchannelArbiter } from '../../agents/multi-agent/breath-valley-backchannel.js';
import { createFastYieldAcousticTracker } from '../../agents/multi-agent/duplex-fast-yield.js';
import { classifyOverlap, type OverlapClass } from '../../speech/turn-taking/index.js';
import type { VoiceEvalScorePayload } from './canary-gate-types.js';

export type ReplayExpectedOutcome =
  'barge_in_yield' | 'hold_backchannel' | 'fire_backchannel' | 'hold_side_talk';

export interface AcousticReplayFrame {
  readonly durationMs: number;
  readonly agentSpeaking: boolean;
  readonly callerVoiced: boolean;
  readonly rmsDb?: number;
  readonly zcr?: number;
  readonly silenceMs?: number;
  readonly voicedMs?: number;
  readonly energyTrendDbPerS?: number;
  readonly hasTrailingInhale?: boolean;
  readonly isDoubleTalk?: boolean;
  readonly vapEndProb?: number;
  readonly overlapTranscript?: string;
  readonly agentSpokenText?: string;
  readonly isSecondarySpeaker?: boolean;
  readonly primarySpeakerScore?: number;
}

export interface AcousticReplayTrace {
  readonly scenario: string;
  readonly expected: ReplayExpectedOutcome;
  readonly route?: string;
  readonly personaId?: string;
  readonly bargeInMinSpeechMs?: number;
  readonly frames: readonly AcousticReplayFrame[];
}

export interface AcousticReplayResult {
  readonly scenario: string;
  readonly expected: ReplayExpectedOutcome;
  readonly yielded: boolean;
  readonly yieldLatencyMs: number | null;
  readonly yieldReason: string;
  readonly falseCutoffCount: number;
  readonly missedYieldCount: number;
  readonly backchannelFiredCount: number;
  readonly backchannelSteppedOnCount: number;
  readonly overlapClassifications: readonly OverlapClass[];
  readonly passed: boolean;
  readonly scorePayload: VoiceEvalScorePayload;
}

function buildScorePayload(params: {
  readonly trace: AcousticReplayTrace;
  readonly yielded: boolean;
  readonly yieldLatencyMs: number | null;
  readonly falseCutoffCount: number;
  readonly backchannelFiredCount: number;
  readonly backchannelSteppedOnCount: number;
}): VoiceEvalScorePayload {
  const isInterruptScenario = params.trace.expected === 'barge_in_yield';
  const interrupts = isInterruptScenario ? 1 : 0;
  const interruptYielded = isInterruptScenario && params.yielded ? 1 : 0;
  const bcSteppedOnRate =
    params.backchannelFiredCount > 0
      ? params.backchannelSteppedOnCount / params.backchannelFiredCount
      : 0;
  const midTurnCutoffRate = params.falseCutoffCount > 0 ? 1 : 0;

  return {
    scenario: params.trace.scenario,
    label: 'deterministic-acoustic-replay',
    replies: 1,
    bargeInYieldMs: params.yieldLatencyMs,
    midTurnCutoffRate,
    talkOver: {
      interrupts,
      interruptYielded,
      interruptStopMs: { p50: params.yieldLatencyMs },
    },
    presence: {
      bcSteppedOnRate,
      bcPerMinListening: params.backchannelFiredCount > 0 ? 6 : 0,
    },
    temporalPhysics: {
      turnTiming: { prematureCutoffRate: midTurnCutoffRate },
      duplexBargeIn: {
        yieldCount: interruptYielded,
        medianYieldMs: params.yieldLatencyMs,
        backchannelSurvivalRate: params.falseCutoffCount === 0 ? 1 : 0,
      },
    },
  };
}

/** Replay a deterministic 20 ms frame trace through the real production voice arbiters. */
export function replayAcousticCallTrace(trace: AcousticReplayTrace): AcousticReplayResult {
  const tracker = createFastYieldAcousticTracker();
  const backchannelArbiter = new BreathValleyBackchannelArbiter(trace.personaId ?? 'ferni');
  const tuning = {
    bargeInMinSpeechMs: trace.bargeInMinSpeechMs ?? 360,
    route: trace.route ?? 'headset',
  };

  let nowMs = 0;
  let speechOnsetMs: number | null = null;
  let yielded = false;
  let yieldLatencyMs: number | null = null;
  let yieldReason = 'none';
  let overlapYielded = false;
  const overlapClassifications: OverlapClass[] = [];

  for (const frame of trace.frames) {
    nowMs += frame.durationMs;

    if (frame.agentSpeaking && frame.overlapTranscript !== undefined) {
      const decision = classifyOverlap({
        transcript: frame.overlapTranscript,
        agentSpokenText: frame.agentSpokenText ?? '',
        overlapDurationMs: frame.voicedMs ?? frame.durationMs,
        isSecondarySpeaker: frame.isSecondarySpeaker,
        primarySpeakerScore: frame.primarySpeakerScore,
      });
      overlapClassifications.push(decision.classification);
      if (decision.shouldInterrupt && !yielded) {
        overlapYielded = true;
        yielded = true;
        yieldLatencyMs = speechOnsetMs !== null ? nowMs - speechOnsetMs : frame.durationMs;
        yieldReason = `overlap:${decision.classification}`;
      }
    }

    if (frame.agentSpeaking && !overlapYielded) {
      const isPrimaryVoice = frame.callerVoiced && !frame.isSecondarySpeaker;
      if (isPrimaryVoice) {
        if (speechOnsetMs === null) speechOnsetMs = nowMs - frame.durationMs;
        const verdict = tracker.observeSpeech(frame.durationMs, tuning, {
          rmsDb: frame.rmsDb,
          zcr: frame.zcr,
        });
        if (verdict.shouldYield && !yielded) {
          yielded = true;
          yieldLatencyMs = nowMs - speechOnsetMs;
          yieldReason = verdict.reason;
        }
      } else if (tracker.observeQuiet(frame.durationMs)) {
        speechOnsetMs = null;
      }
    } else if (!frame.agentSpeaking) {
      backchannelArbiter.observeFrame({
        report: {
          silenceMs: frame.silenceMs ?? 0,
          voicedMs: frame.voicedMs ?? 0,
          energyTrendDbPerS: frame.energyTrendDbPerS ?? 0,
          hasTrailingInhale: frame.hasTrailingInhale ?? false,
          isDoubleTalk: frame.isDoubleTalk ?? false,
        },
        nowMs,
        agentSpeaking: false,
        vapEndProb: frame.vapEndProb ?? 0,
      });
    }
  }

  const bcMetrics = backchannelArbiter.snapshot();
  const falseCutoffCount =
    (trace.expected === 'hold_backchannel' || trace.expected === 'hold_side_talk') && yielded
      ? 1
      : 0;
  const missedYieldCount = trace.expected === 'barge_in_yield' && !yielded ? 1 : 0;
  const passed =
    trace.expected === 'barge_in_yield'
      ? yielded && missedYieldCount === 0
      : trace.expected === 'fire_backchannel'
        ? bcMetrics.firedCount > 0 && bcMetrics.abortedOnResumeCount === 0
        : falseCutoffCount === 0;

  return {
    scenario: trace.scenario,
    expected: trace.expected,
    yielded,
    yieldLatencyMs,
    yieldReason,
    falseCutoffCount,
    missedYieldCount,
    backchannelFiredCount: bcMetrics.firedCount,
    backchannelSteppedOnCount: bcMetrics.abortedOnResumeCount,
    overlapClassifications,
    passed,
    scorePayload: buildScorePayload({
      trace,
      yielded,
      yieldLatencyMs,
      falseCutoffCount,
      backchannelFiredCount: bcMetrics.firedCount,
      backchannelSteppedOnCount: bcMetrics.abortedOnResumeCount,
    }),
  };
}

function repeatFrames(count: number, frame: AcousticReplayFrame): AcousticReplayFrame[] {
  return Array.from({ length: count }, () => ({ ...frame }));
}

/** Canonical deterministic full-duplex traces covering barge-in, backchannels, and side-talk. */
export const DEFAULT_FRONTIER_REPLAY_TRACES: readonly AcousticReplayTrace[] = [
  {
    scenario: 'assertive_floor_take_barge_in',
    expected: 'barge_in_yield',
    frames: repeatFrames(12, {
      durationMs: 20,
      agentSpeaking: true,
      callerVoiced: true,
      rmsDb: -18,
      zcr: 0.2,
    }),
  },
  {
    scenario: 'soft_backchannel_survival',
    expected: 'hold_backchannel',
    frames: [
      ...repeatFrames(6, {
        durationMs: 20,
        agentSpeaking: true,
        callerVoiced: true,
        rmsDb: -34,
        zcr: 0.06,
      }),
      {
        durationMs: 20,
        agentSpeaking: true,
        callerVoiced: false,
        overlapTranscript: 'mm-hmm',
        agentSpokenText: 'So when you look at next week',
        voicedMs: 120,
      },
    ],
  },
  {
    scenario: 'breath_valley_backchannel_lock',
    expected: 'fire_backchannel',
    frames: [140, 160, 180, 200].map((silenceMs) => ({
      durationMs: 20,
      agentSpeaking: false,
      callerVoiced: false,
      voicedMs: 1600,
      silenceMs,
      energyTrendDbPerS: -4.2,
      hasTrailingInhale: true,
      vapEndProb: 0.2,
    })),
  },
  {
    scenario: 'secondary_speaker_side_talk_hold',
    expected: 'hold_side_talk',
    frames: [
      ...repeatFrames(15, {
        durationMs: 20,
        agentSpeaking: true,
        callerVoiced: true,
        rmsDb: -19,
        zcr: 0.2,
        isSecondarySpeaker: true,
      }),
      {
        durationMs: 20,
        agentSpeaking: true,
        callerVoiced: false,
        overlapTranscript: 'honey can you grab that',
        agentSpokenText: 'Let us walk through your plan',
        isSecondarySpeaker: true,
        primarySpeakerScore: 0.2,
      },
    ],
  },
];
