/**
 * Types for the Full-Duplex Voice Canary Gate & Multi-Scenario Scorecard Engine.
 * Aligns directly with `scripts/voice-eval/score.mjs` (`*.score.json`).
 */

export type CanaryDecision = 'promote' | 'hold' | 'rollback';

export type CanaryDiagnosticTag =
  | 'insufficient_evidence'
  | 'timing_invalid'
  | 'gate_predicate_failure'
  | 'audible_false_start'
  | 'markup_leak'
  | 'phantom_echo'
  | 'self_interruption'
  | 'therapist_register'
  | 'stt_wer_regression'
  | 'latency_p50_regression'
  | 'latency_p50_ceiling'
  | 'latency_p90_regression'
  | 'perceived_delay_regression'
  | 'barge_in_slow_yield'
  | 'barge_in_missed_yield'
  | 'backchannel_step_on'
  | 'mid_turn_cutoff'
  | 'hesitation_double_stack'
  | 'filled_pause_underflow'
  | 't4_hold_bloat'
  | 'cold_pod_t1_spike'
  | 'vshuman_regression'
  | 'question_end_rate_high'
  | 'self_repair_low'
  | 'words_elasticity_collapsed';

export interface HumannessSummary {
  turns?: number | null;
  wordsPerTurn?: {
    p25?: number | null;
    p50?: number | null;
    p75?: number | null;
    p90?: number | null;
  } | null;
  questionEndRate?: number | null;
  selfRepairRate?: number | null;
  filledPausesPer100Words?: number | null;
  disagreeRate?: number | null;
  markupArtifactRate?: number | null;
}

/** Payload produced by `scripts/voice-eval/score.mjs` plus optional gate/turn extensions. */
export interface VoiceEvalScorePayload {
  scenario?: string;
  label?: string;
  users?: readonly string[];
  replies?: number;
  callerAudio?: {
    runs?: number;
    timingInvalid?: ReadonlyArray<{ file?: string; maxRatio?: number }>;
  } | null;
  replyDelayMs?: { p50?: number | null; p90?: number | null; n?: number | null } | string | null;
  perceivedDelayMs?: { p50?: number | null; p90?: number | null } | string | null;
  turnDelaysMs?: readonly number[];
  gate?: { passed: number; total: number; failedPredicates?: readonly string[] } | null;
  audibleFalseStarts?: number | string | null;
  markupInCaptions?: number | null;
  therapistRate?: number | null;
  questionEndRate?: number | null;
  stt?: { edits?: number | null; refWords?: number | null; wer?: number | null } | null;
  echo?: { phantomCallerCaptions?: number | null; selfInterruptions?: number | null } | null;
  talkOver?:
    | {
        interrupts?: number | null;
        interruptYielded?: number | null;
        interruptStopMs?: { p50?: number | null } | null;
      }
    | string
    | null;
  presence?: { bcSteppedOnRate?: number | null; bcPerMinListening?: number | null } | string | null;
  temporalPhysics?:
    | {
        compositeScore?: number | null;
        turnTiming?: { prematureCutoffRate?: number | null } | null;
        duplexBargeIn?: {
          yieldCount?: number | null;
          medianYieldMs?: number | null;
          backchannelSurvivalRate?: number | null;
        } | null;
      }
    | string
    | null;
  humanness?: HumannessSummary | null;
  vsHuman?: Record<string, { value?: number | null; ok?: boolean }> | null;
  bargeInYieldMs?: number | null;
  midTurnCutoffRate?: number | null;
}

export interface CanaryThresholds {
  minRuns: number;
  sttWerBaselineMax: number;
  sttWerRollbackMax: number;
  sttWerMaxDelta: number;
  replyDelayP50CeilingMs: number;
  replyDelayP50RollbackDeltaMs: number;
  replyDelayP50HoldDeltaMs: number;
  replyDelayP90RollbackDeltaMs: number;
  replyDelayP90HoldDeltaMs: number;
  perceivedDelayP50RollbackDeltaMs: number;
  perceivedDelayP50HoldDeltaMs: number;
  bargeInYieldMaxMs: number;
  bargeInYieldMaxDeltaMs: number;
  bcSteppedOnMaxRate: number;
  midTurnCutoffMaxRate: number;
  filledPausesMin: number;
  filledPausesMax: number;
  selfRepairRateMin: number;
  questionEndRateMax: number;
  wordsSpreadMin: number;
  t4HoldBloatDeltaMs: number;
  t4HoldBloatRollbackDeltaMs: number;
  coldPodT1FloorMs: number;
  coldPodT1SpikeAboveRestMs: number;
}

export interface AggregatedCohortMetrics {
  runs: number;
  timingInvalidRuns: number;
  scenarios: string[];
  gatePassed: number;
  gateTotal: number;
  gateFailedPredicates: string[];
  audibleFalseStarts: number;
  markupInCaptions: number;
  phantomEchoes: number;
  selfInterrupts: number;
  therapistRateMax: number | null;
  sttWer: number | null;
  replyDelayP50Ms: number | null;
  replyDelayP90Ms: number | null;
  perceivedDelayP50Ms: number | null;
  perceivedDelayP90Ms: number | null;
  bargeInYieldMs: number | null;
  bargeInMissedYields: number;
  bcSteppedOnRate: number | null;
  midTurnCutoffRate: number | null;
  vsHumanPassed: number | null;
  vsHumanTotal: number | null;
  filledPausesPer100Words: number | null;
  selfRepairRate: number | null;
  questionEndRate: number | null;
  wordsPerTurnP25: number | null;
  wordsPerTurnP50: number | null;
  wordsPerTurnP75: number | null;
  turn1DelayMs: number | null;
  turn4DelayMs: number | null;
  restTurnsMedianMs: number | null;
}

export interface MetricDelta {
  metric: string;
  unit: string;
  baseline: number | null;
  candidate: number | null;
  delta: number | null;
  improved: boolean | null;
}

export interface CanaryFinding {
  severity: 'rollback' | 'hold' | 'info';
  tag: CanaryDiagnosticTag;
  metric: string;
  message: string;
  baseline?: number | null;
  candidate?: number | null;
  delta?: number | null;
  threshold?: number | null;
}

export interface EvaluateVoiceCanaryOptions {
  minRuns?: number;
  thresholds?: Partial<CanaryThresholds>;
  baselineLabel?: string;
  candidateLabel?: string;
}

export interface VoiceCanaryEvaluation {
  decision: CanaryDecision;
  baselineRuns: number;
  candidateRuns: number;
  baseline: AggregatedCohortMetrics;
  candidate: AggregatedCohortMetrics;
  deltas: MetricDelta[];
  findings: CanaryFinding[];
  diagnosticTags: CanaryDiagnosticTag[];
  summaryMarkdown: string;
}
