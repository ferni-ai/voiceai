/**
 * Relational Alliance Micro-Rupture Detection & Graceful Repair Engine
 *
 * Detects subtle conversational alliance ruptures (withdrawal, confrontation,
 * or pacing mismatch) from turn-level behavioral cues and generates a warm,
 * zero-defensiveness repair directive that pauses unsolicited advice until
 * trust is re-attuned.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/epistemic-repair/rupture-repair
 */

type RuptureKind = 'none' | 'withdrawal' | 'confrontation' | 'pacing_mismatch';

export interface AllianceTurnSignal {
  /** Ratio of recent caller reply length to their call baseline (e.g. 0.25 = sharp drop). */
  replyLengthRatio: number;
  /** Number of caller barge-ins / interruptions over the last 3 turns (0..10). */
  recentBargeIns: number;
  /** Sudden curt/polite shutdown phrasing ("sure, fine, whatever, thanks") in [0, 1]. */
  curtPolitenessScore: number;
  /** Consecutive ignored or deflected companion suggestions (0..10). */
  ignoredSuggestions: number;
  /** Change in vocal/lexical warmth relative to baseline in [-1, 1]. */
  warmthDelta: number;
}

interface AllianceRepairAssessment {
  ruptureDetected: boolean;
  ruptureKind: RuptureKind;
  ruptureSeverity: number;
  shouldPauseAdvice: boolean;
  repairDirective: string;
}

function clamp01(val: number): number {
  return Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0;
}

function round4(val: number): number {
  return Number(val.toFixed(4));
}

/**
 * Assesses conversational alliance health and produces a zero-ego repair move
 * whenever a micro-rupture crosses the clinical repair threshold.
 */
export function assessAllianceRupture(signal: AllianceTurnSignal): AllianceRepairAssessment {
  const lengthDrop = clamp01(1 - Math.max(0, Math.min(2, signal.replyLengthRatio)));
  const bargeInLoad = clamp01(Math.max(0, signal.recentBargeIns) / 3);
  const curtness = clamp01(signal.curtPolitenessScore);
  const deflection = clamp01(Math.max(0, signal.ignoredSuggestions) / 3);
  const warmthLoss = clamp01(-Math.max(-1, Math.min(1, signal.warmthDelta)));

  const withdrawalScore = clamp01(0.45 * lengthDrop + 0.35 * curtness + 0.2 * warmthLoss);
  const confrontationScore = clamp01(0.55 * bargeInLoad + 0.25 * warmthLoss + 0.2 * curtness);
  const pacingScore = clamp01(0.6 * deflection + 0.25 * bargeInLoad + 0.15 * lengthDrop);

  const maxScore = Math.max(withdrawalScore, confrontationScore, pacingScore);
  const ruptureDetected = maxScore >= 0.52;

  let ruptureKind: RuptureKind = 'none';
  if (ruptureDetected) {
    if (confrontationScore >= withdrawalScore && confrontationScore >= pacingScore) {
      ruptureKind = 'confrontation';
    } else if (withdrawalScore >= pacingScore) {
      ruptureKind = 'withdrawal';
    } else {
      ruptureKind = 'pacing_mismatch';
    }
  }

  let repairDirective: string;
  if (ruptureKind === 'withdrawal') {
    repairDirective =
      'Notice the quiet pull-back without defensiveness. Pause advice, apologize lightly if you missed the mark, and ask what actually matters most right now.';
  } else if (ruptureKind === 'confrontation') {
    repairDirective =
      'Slow down immediately and drop the agenda. Own the friction warmly in one short sentence and hand the floor back to them.';
  } else if (ruptureKind === 'pacing_mismatch') {
    repairDirective =
      'Stop offering next steps. Acknowledge you jumped into fixing too fast and ask if they just want a listening ear right now.';
  } else {
    repairDirective = 'Alliance feels steady. Stay present and natural.';
  }

  return {
    ruptureDetected,
    ruptureKind,
    ruptureSeverity: round4(maxScore),
    shouldPauseAdvice: ruptureDetected,
    repairDirective,
  };
}
