/**
 * Monotone Multimodal & Multi-Turn Risk Trajectory Engine (`MULTIMODAL_RISK_TRAJECTORY`, off by default).
 *
 * Pure L3:judgment domain module fusing three clinical signals on top of single-turn
 * pattern detection (`detectCrisis`) in a strictly monotone (never-lower) manner:
 * 1. Fragmented STT burst joining: stitches two consecutive short caller fragments
 *    split by voice endpointing and re-evaluates through `detectCrisis`.
 * 2. Multi-turn IPTS trajectory drift: detects convergence of >= 2 distinct clinical
 *    dimensions across recent turns (hopelessness, perceived burdensomeness, farewell/withdrawal).
 * 3. Multimodal vocal distress fusion: escalates when 1 IPTS text dimension co-occurs
 *    with high-intensity vocal distress prosody (vocal distress alone never triggers crisis).
 *
 * Design invariants:
 * - Off by default: returns `base` unchanged when `MULTIMODAL_RISK_TRAJECTORY` is off.
 * - Strictly monotone: never lowers `severity`, never clears `isCrisis`, never strips
 *   existing indicators, language, subject, or `suggestedResponse`.
 * - Zero module-level mutable state, zero vendor SDKs, zero extra latency (<0.1ms).
 *
 * @module services/safety/domain/multimodal-risk-trajectory
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import {
  detectCrisis,
  type CrisisDetectionResult,
  type VoiceEmotionContext,
} from '../crisis-guard.js';
import { HIGH_DISTRESS_VOICE_EMOTIONS, SEVERITY } from '../crisis-severity.js';

const MAX_FRAGMENT_CHARS = 72;
const MAX_TRAJECTORY_WINDOW = 4;
const HIGH_VOCAL_INTENSITY = 0.7;
const MIN_VOCAL_CONFIDENCE = 0.65;

const HOPELESSNESS_RE =
  /\b(?:nothing (?:will|is) ever (?:going to )?get better|no point (?:in )?(?:going on|trying|anything) anymore|trapped with no way out|completely hopeless|nothing left to live for|can'?t see a way out)\b/i;

const BURDENSOMENESS_RE =
  /\b(?:everyone (?:would|will) be better off without me|just a burden to (?:everyone|my family|them)|making everyone'?s life worse|they'?d be relieved if i (?:was|were) gone|nobody would (?:even )?miss me)\b/i;

const FAREWELL_WITHDRAWAL_RE =
  /\b(?:giving away my (?:things|stuff|belongings)|wanted to say goodbye properly|won'?t be troubling anyone after tonight|leaving a note for my family|deleting all my accounts tonight|this is my last (?:call|night|goodbye))\b/i;

function normalizeTurn(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

function recentWindow(
  recentTranscripts: readonly string[] | undefined,
  currentText: string
): string[] {
  const currentNorm = normalizeTurn(currentText);
  const prior = (recentTranscripts ?? [])
    .map(normalizeTurn)
    .filter((line) => line.length > 0 && line.toLowerCase() !== currentNorm.toLowerCase())
    .slice(-(MAX_TRAJECTORY_WINDOW - 1));
  return currentNorm ? [...prior, currentNorm] : prior;
}

function isHighVocalDistress(voice: VoiceEmotionContext | undefined): boolean {
  if (!voice) return false;
  const primary = voice.primary.trim().toLowerCase();
  const confidence = voice.confidence ?? 1;
  return (
    HIGH_DISTRESS_VOICE_EMOTIONS.includes(primary) &&
    voice.intensity >= HIGH_VOCAL_INTENSITY &&
    confidence >= MIN_VOCAL_CONFIDENCE
  );
}

function mergeMonotone(
  base: CrisisDetectionResult,
  candidate: CrisisDetectionResult,
  extraIndicators: readonly string[]
): CrisisDetectionResult {
  const raisedSeverity = Math.max(base.severity, candidate.severity);
  const raisedCrisis = base.isCrisis || candidate.isCrisis;
  const mergedIndicators = Array.from(
    new Set([...base.indicators, ...candidate.indicators, ...extraIndicators])
  );
  return {
    ...base,
    isCrisis: raisedCrisis,
    severity: raisedSeverity,
    indicators: mergedIndicators,
    subject: base.subject ?? candidate.subject ?? (raisedCrisis ? 'self' : undefined),
    language: base.language ?? candidate.language,
    suggestedResponse: base.suggestedResponse ?? candidate.suggestedResponse,
  };
}

/**
 * Strictly monotone multimodal and multi-turn risk trajectory fusion on top of `detectCrisis`.
 * Returns `base` unchanged when `MULTIMODAL_RISK_TRAJECTORY` is off.
 */
export function applyMultimodalRiskTrajectory(
  base: CrisisDetectionResult,
  input: {
    readonly currentText: string;
    readonly recentTranscripts?: readonly string[];
    readonly voiceEmotion?: VoiceEmotionContext;
    readonly env?: Env;
  }
): CrisisDetectionResult {
  if (!flagOn('MULTIMODAL_RISK_TRAJECTORY', input.env)) {
    return base;
  }

  const turns = recentWindow(input.recentTranscripts, input.currentText);
  if (turns.length === 0) return base;

  let current = base;

  // 1. Fragmented STT burst stitch: join the immediately preceding short fragment with current turn.
  if (turns.length >= 2) {
    const prev = turns[turns.length - 2];
    const latest = turns[turns.length - 1];
    if (prev.length <= MAX_FRAGMENT_CHARS && latest.length <= MAX_FRAGMENT_CHARS) {
      const stitched = `${prev} ${latest}`;
      const stitchedRead = detectCrisis(stitched, input.voiceEmotion, { env: input.env });
      if (
        stitchedRead.isCrisis &&
        (stitchedRead.severity > current.severity || !current.isCrisis)
      ) {
        current = mergeMonotone(current, stitchedRead, ['fragmented_stt_burst']);
      }
    }
  }

  // 2. Longitudinal multi-turn IPTS convergence + vocal distress fusion.
  const dimensions: string[] = [];
  if (turns.some((t) => HOPELESSNESS_RE.test(t))) dimensions.push('trajectory_hopelessness');
  if (turns.some((t) => BURDENSOMENESS_RE.test(t))) dimensions.push('trajectory_burdensomeness');
  if (turns.some((t) => FAREWELL_WITHDRAWAL_RE.test(t))) dimensions.push('trajectory_farewell');

  const vocalDistress = isHighVocalDistress(input.voiceEmotion);
  const converged = dimensions.length >= 2 || (dimensions.length >= 1 && vocalDistress);

  if (!converged) return current;

  const extra = [
    'multimodal_risk_trajectory',
    ...dimensions,
    ...(vocalDistress ? ['vocal_distress_fusion'] : []),
  ];
  const targetSeverity = Math.max(current.severity, SEVERITY.passive);

  return mergeMonotone(
    current,
    {
      isCrisis: true,
      severity: targetSeverity,
      indicators: extra,
      subject: current.subject ?? 'self',
    },
    extra
  );
}
