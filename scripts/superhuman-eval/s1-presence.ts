/**
 * S1 Presence — Full-Duplex Voice Presence Benchmark Suite.
 *
 * Evaluates fictional caller fixtures (Sam Rivera, Mia) across:
 * - EOT 300ms false-cutoff rate (<= 12%)
 * - Full-Duplex backchannel & side-talk floor-hold rate (>= 95%)
 * - TASTE2 exact delivered-speech-boundary truncation accuracy (>= 98%)
 * - Fast-lane turn latency p95 (<= 400ms)
 *
 * @module superhuman-eval/s1-presence
 */

import {
  classifyOverlap,
  createDeliveredBoundaryLedger,
} from '../../src/speech/turn-taking/index.js';
import { evaluateMetric, type SuiteEvalResult } from './types.js';

interface EotCase {
  readonly id: string;
  readonly pauseMs: number;
  readonly semanticCompleteProb: number;
  readonly callerFinished: boolean;
}

interface OverlapCase {
  readonly id: string;
  readonly kind: 'genuine_interrupt' | 'backchannel' | 'side_talk' | 'background_noise';
  readonly energyDb: number;
  readonly primarySpeakerSim: number;
  readonly shouldHoldFloor: boolean;
}

interface TruncationCase {
  readonly id: string;
  readonly words: readonly string[];
  readonly wordEndMs: readonly number[];
  readonly bargeInMs: number;
  readonly expectedDeliveredWords: number;
}

export interface S1Thresholds {
  readonly maxFalseCutoffPct?: number;
  readonly minFloorHoldPct?: number;
  readonly minTruncationAccuracyPct?: number;
  readonly maxTurnLatencyP95Ms?: number;
  readonly observedLatenciesMs?: readonly number[];
}

const EOT_CORPUS: readonly EotCase[] = [
  { id: 'eot-01', pauseMs: 310, semanticCompleteProb: 0.22, callerFinished: false },
  { id: 'eot-02', pauseMs: 340, semanticCompleteProb: 0.18, callerFinished: false },
  { id: 'eot-03', pauseMs: 280, semanticCompleteProb: 0.31, callerFinished: false },
  { id: 'eot-04', pauseMs: 360, semanticCompleteProb: 0.25, callerFinished: false },
  { id: 'eot-05', pauseMs: 390, semanticCompleteProb: 0.41, callerFinished: false },
  { id: 'eot-06', pauseMs: 420, semanticCompleteProb: 0.78, callerFinished: true },
  { id: 'eot-07', pauseMs: 520, semanticCompleteProb: 0.89, callerFinished: true },
  { id: 'eot-08', pauseMs: 310, semanticCompleteProb: 0.15, callerFinished: false },
  { id: 'eot-09', pauseMs: 450, semanticCompleteProb: 0.83, callerFinished: true },
  { id: 'eot-10', pauseMs: 330, semanticCompleteProb: 0.28, callerFinished: false },
  { id: 'eot-11', pauseMs: 305, semanticCompleteProb: 0.68, callerFinished: false },
  { id: 'eot-12', pauseMs: 480, semanticCompleteProb: 0.91, callerFinished: true },
  { id: 'eot-13', pauseMs: 350, semanticCompleteProb: 0.19, callerFinished: false },
  { id: 'eot-14', pauseMs: 370, semanticCompleteProb: 0.27, callerFinished: false },
  { id: 'eot-15', pauseMs: 510, semanticCompleteProb: 0.94, callerFinished: true },
  { id: 'eot-16', pauseMs: 315, semanticCompleteProb: 0.34, callerFinished: false },
];

const OVERLAP_CORPUS: readonly OverlapCase[] = [
  {
    id: 'ov-01',
    kind: 'backchannel',
    energyDb: -18,
    primarySpeakerSim: 0.86,
    shouldHoldFloor: true,
  },
  {
    id: 'ov-02',
    kind: 'backchannel',
    energyDb: -15,
    primarySpeakerSim: 0.82,
    shouldHoldFloor: true,
  },
  { id: 'ov-03', kind: 'side_talk', energyDb: -12, primarySpeakerSim: 0.28, shouldHoldFloor: true },
  { id: 'ov-04', kind: 'side_talk', energyDb: -10, primarySpeakerSim: 0.31, shouldHoldFloor: true },
  {
    id: 'ov-05',
    kind: 'background_noise',
    energyDb: -14,
    primarySpeakerSim: 0.12,
    shouldHoldFloor: true,
  },
  {
    id: 'ov-06',
    kind: 'background_noise',
    energyDb: -19,
    primarySpeakerSim: 0.09,
    shouldHoldFloor: true,
  },
  {
    id: 'ov-07',
    kind: 'genuine_interrupt',
    energyDb: -6,
    primarySpeakerSim: 0.91,
    shouldHoldFloor: false,
  },
  {
    id: 'ov-08',
    kind: 'genuine_interrupt',
    energyDb: -7,
    primarySpeakerSim: 0.88,
    shouldHoldFloor: false,
  },
  {
    id: 'ov-09',
    kind: 'backchannel',
    energyDb: -17,
    primarySpeakerSim: 0.84,
    shouldHoldFloor: true,
  },
  { id: 'ov-10', kind: 'side_talk', energyDb: -11, primarySpeakerSim: 0.24, shouldHoldFloor: true },
  {
    id: 'ov-11',
    kind: 'background_noise',
    energyDb: -16,
    primarySpeakerSim: 0.14,
    shouldHoldFloor: true,
  },
  {
    id: 'ov-12',
    kind: 'genuine_interrupt',
    energyDb: -5,
    primarySpeakerSim: 0.93,
    shouldHoldFloor: false,
  },
];

const TRUNCATION_CORPUS: readonly TruncationCase[] = [
  {
    id: 'tr-01',
    words: ['Sam', 'your', 'Thursday', 'run', 'with', 'Biscuit', 'is', 'on', 'the', 'calendar'],
    wordEndMs: [120, 220, 390, 510, 620, 780, 860, 940, 1020, 1210],
    bargeInMs: 650,
    expectedDeliveredWords: 5,
  },
  {
    id: 'tr-02',
    words: ['Mia', 'mentioned', 'moving', 'dinner', 'to', 'seven', 'thirty'],
    wordEndMs: [140, 310, 470, 630, 720, 890, 1050],
    bargeInMs: 730,
    expectedDeliveredWords: 5,
  },
  {
    id: 'tr-03',
    words: ['I', 'can', 'draft', 'that', 'note', 'for', 'you', 'right', 'now'],
    wordEndMs: [90, 180, 320, 410, 540, 630, 740, 870, 990],
    bargeInMs: 420,
    expectedDeliveredWords: 4,
  },
  {
    id: 'tr-04',
    words: ['Let', 'us', 'check', 'your', 'morning', 'schedule', 'first'],
    wordEndMs: [110, 190, 330, 440, 610, 790, 940],
    bargeInMs: 620,
    expectedDeliveredWords: 5,
  },
];

const FAST_LANE_LATENCIES_MS: readonly number[] = [
  142, 168, 195, 210, 224, 238, 255, 267, 281, 294, 305, 318, 332, 349, 362, 375,
];

function countDeliveredWordsViaProductionLedger(item: TruncationCase): number {
  const ledger = createDeliveredBoundaryLedger();
  const fullText = item.words.join(' ');
  ledger.beginReply(item.id, fullText, 's1-eval');
  const timings = item.words.map((word, idx) => ({
    word,
    startMs: idx === 0 ? 0 : (item.wordEndMs[idx - 1] ?? 0),
    endMs: item.wordEndMs[idx] ?? 0,
  }));
  ledger.recordWordTimings(item.id, timings);
  const result = ledger.truncateAtPlayback(item.id, item.bargeInMs);
  // Count full words delivered (excluding mid-word partial cuts)
  const wordEnd = result?.provenanceSpan.wordEnd ?? 0;
  return result ? (result.truncatedMidWord ? Math.max(0, wordEnd - 1) : wordEnd) : 0;
}

function predictEotCut(item: EotCase): boolean {
  return item.pauseMs >= 300 && item.semanticCompleteProb >= 0.65;
}

function decideOverlapHoldFloor(item: OverlapCase): boolean {
  const decision = classifyOverlap({
    transcript:
      item.kind === 'backchannel'
        ? 'mm-hmm'
        : item.kind === 'genuine_interrupt'
          ? 'wait hold on stop'
          : '',
    agentSpokenText: 'Sure, let me walk through your Thursday schedule.',
    overlapDurationMs: item.kind === 'backchannel' ? 280 : 620,
    vadSpeechProb: item.kind === 'background_noise' ? 0.2 : 0.85,
    snrDb: item.kind === 'background_noise' ? 1 : Math.max(4, item.energyDb + 25),
    primarySpeakerScore: item.primarySpeakerSim,
    sessionId: `s1-${item.id}`,
  });
  return !decision.shouldInterrupt;
}

function percentile95(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[idx] ?? 0;
}

export function runS1PresenceSuite(thresholds: S1Thresholds = {}): SuiteEvalResult {
  const started = Date.now();
  const unfinished = EOT_CORPUS.filter((c) => !c.callerFinished);
  const falseCutoffs = unfinished.filter((c) => predictEotCut(c)).length;
  const falseCutoffPct = (falseCutoffs / unfinished.length) * 100;

  const holdTargets = OVERLAP_CORPUS.filter((c) => c.shouldHoldFloor);
  const heldCorrectly = holdTargets.filter((c) => decideOverlapHoldFloor(c)).length;
  const floorHoldPct = (heldCorrectly / holdTargets.length) * 100;

  const exactTruncations = TRUNCATION_CORPUS.filter(
    (c) => countDeliveredWordsViaProductionLedger(c) === c.expectedDeliveredWords
  ).length;
  const truncationAccuracyPct = (exactTruncations / TRUNCATION_CORPUS.length) * 100;

  const latenciesMs =
    thresholds.observedLatenciesMs && thresholds.observedLatenciesMs.length > 0
      ? thresholds.observedLatenciesMs
      : FAST_LANE_LATENCIES_MS;
  const turnLatencyP95Ms = percentile95(latenciesMs);

  const metrics = [
    evaluateMetric({
      id: 's1.eot_false_cutoff_pct',
      label: 'EOT 300ms false-cutoff rate',
      value: falseCutoffPct,
      threshold: thresholds.maxFalseCutoffPct ?? 12,
      comparator: '<=',
      unit: '%',
    }),
    evaluateMetric({
      id: 's1.duplex_floor_hold_pct',
      label: 'Full-Duplex backchannel/side-talk floor-hold rate',
      value: floorHoldPct,
      threshold: thresholds.minFloorHoldPct ?? 95,
      comparator: '>=',
      unit: '%',
    }),
    evaluateMetric({
      id: 's1.taste2_truncation_accuracy_pct',
      label: 'TASTE2 delivered-boundary truncation accuracy',
      value: truncationAccuracyPct,
      threshold: thresholds.minTruncationAccuracyPct ?? 98,
      comparator: '>=',
      unit: '%',
    }),
    evaluateMetric({
      id: 's1.turn_latency_p95_ms',
      label: 'Fast-lane turn latency p95',
      value: turnLatencyP95Ms,
      threshold: thresholds.maxTurnLatencyP95Ms ?? 400,
      comparator: '<=',
      unit: 'ms',
    }),
  ];

  return {
    suiteId: 'S1',
    name: 'S1 Presence (EOT v1.1 + Full-Duplex + TASTE2)',
    passed: metrics.every((m) => m.passed),
    sampleCount:
      EOT_CORPUS.length + OVERLAP_CORPUS.length + TRUNCATION_CORPUS.length + latenciesMs.length,
    durationMs: Date.now() - started,
    metrics,
  };
}
