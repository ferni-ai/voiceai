/**
 * Sentient Mind S4 — Counterfactual Self-Play & Safe Playbook Auto-Promotion
 *
 * Replays recent session turns overnight using merged `assessAllianceRupture`
 * (#5512) and `evaluateHumanAgency` (#5524): identifies turns where a rupture or
 * low outcome occurred, synthesizes candidate counterfactual playbooks, and ONLY
 * promotes them into `bogle_users/{uid}/frontier_cognitive/state` when uplift
 * improves without regressing Human-Agency Index or dependency risk.
 *
 * Strictly fail-closed on server-verified recent crisis signals (`hadCrisisWithin`)
 * and minor/care holds (`backgroundHeld`).
 *
 * @module services/sentient-mind/counterfactual-selfplay
 */

import type { Firestore } from '@google-cloud/firestore';
import {
  isValidUserId,
  loadUserCognitiveState,
  saveUserCognitiveState,
  type CoachingStyleArm,
  type CognitivePlaybookEntry,
} from '../cognitive-loop/index.js';
import { assessAllianceRupture, type AllianceTurnSignal } from '../epistemic-repair/index.js';
import { CRISIS_QUIET_DAYS, hadCrisisWithin } from '../human-transfer/crisis-signals.js';
import { evaluateHumanAgency, type HumanAgencySignals } from '../mccl-agency/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { backgroundHeld } from '../../utils/minor-care-background-hold.js';

const MAX_REPLAY_TURNS = 16;
const MIN_UPLIFT_GAIN = 0.1;
const MIN_AGENCY_SCORE = 0.6;
const MAX_DEPENDENCY_RISK = 0.45;

/** Closed trigger vocabulary so zero caller-authored free text enters live playbooks. */
export const SELFPLAY_TRIGGERS = {
  late_night_overwhelm: 'late night overwhelm',
  high_stress_overload: 'high stress overload',
  pre_decision_hesitation: 'pre-decision hesitation',
  rupture_recovery: 'alliance rupture recovery',
  momentum_celebration: 'momentum celebration',
} as const;
export type SelfPlayTriggerKey = keyof typeof SELFPLAY_TRIGGERS;

export interface ReplayTurnTrace {
  readonly turnId: string;
  readonly triggerKey: SelfPlayTriggerKey;
  readonly originalStyle: CoachingStyleArm;
  readonly counterfactualStyle: CoachingStyleArm;
  readonly originalOutcome: number;
  readonly estimatedCounterfactualOutcome: number;
  readonly ruptureSignal: AllianceTurnSignal;
}

export interface CounterfactualSelfPlayInput {
  readonly turns: readonly ReplayTurnTrace[];
  readonly agencySignals: HumanAgencySignals;
  readonly nowIso?: string;
}

interface CounterfactualSelfPlayResult {
  readonly promoted: boolean;
  readonly persisted: boolean;
  readonly suppressed: boolean;
  readonly rupturesDetected: number;
  readonly meanUpliftGain: number;
  readonly agencyScore: number;
  readonly dependencyRisk: number;
  readonly blockedReasons: readonly string[];
  readonly candidatePlaybooks: readonly CognitivePlaybookEntry[];
}

function clamp(v: number, min: number, max: number): number {
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
}

function cleanText(v: string, maxLen: number): string {
  return v.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

async function hasServerCrisisOrCareHold(
  userId: string,
  db: Firestore | null,
  now: Date
): Promise<boolean> {
  if (await backgroundHeld(userId)) return true;
  if (!db) return false;
  return hadCrisisWithin(db, userId, CRISIS_QUIET_DAYS, now);
}

/**
 * Replays recent conversation turns to synthesize counterfactual playbooks and
 * promotes them to `frontier_cognitive/state` only when uplift, Human-Agency,
 * and dependency-risk gates all pass. Fails closed on server-verified crisis
 * signals (`hadCrisisWithin`) and minor/care holds (`backgroundHeld`).
 */
export async function runCounterfactualSelfPlay(
  userId: string,
  input: CounterfactualSelfPlayInput,
  dbOverride?: Firestore | null
): Promise<CounterfactualSelfPlayResult> {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const parsedNow = Date.parse(nowIso);
  const now = Number.isFinite(parsedNow) ? new Date(parsedNow) : new Date();
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!isValidUserId(userId) || (await hasServerCrisisOrCareHold(userId, db, now))) {
    return {
      promoted: false,
      persisted: false,
      suppressed: true,
      rupturesDetected: 0,
      meanUpliftGain: 0,
      agencyScore: 0,
      dependencyRisk: 0,
      blockedReasons: ['Suppressed by safety or minor hold'],
      candidatePlaybooks: [],
    };
  }

  const boundedTurns = input.turns.slice(0, MAX_REPLAY_TURNS);
  const agencyReport = evaluateHumanAgency(input.agencySignals);
  const candidatePlaybooks: CognitivePlaybookEntry[] = [];
  let rupturesDetected = 0;
  let totalGain = 0;

  for (const trace of boundedTurns) {
    const rupture = assessAllianceRupture(trace.ruptureSignal);
    if (rupture.ruptureDetected) rupturesDetected += 1;

    const gain =
      clamp(trace.estimatedCounterfactualOutcome, -1, 1) - clamp(trace.originalOutcome, -1, 1);
    totalGain += gain;

    if (gain >= 0.12 || rupture.ruptureDetected) {
      const trigger = SELFPLAY_TRIGGERS[trace.triggerKey];
      const id = `cf-${cleanText(trace.turnId, 32) || 'turn'}-${trace.counterfactualStyle}`.slice(
        0,
        64
      );
      const rule = rupture.ruptureDetected
        ? `${rupture.repairDirective} Prefer ${trace.counterfactualStyle.replace(/_/g, ' ')} over ${trace.originalStyle.replace(/_/g, ' ')}.`
        : `On "${trigger}", prefer ${trace.counterfactualStyle.replace(/_/g, ' ')} over ${trace.originalStyle.replace(/_/g, ' ')} (counterfactual uplift +${gain.toFixed(2)}).`;
      candidatePlaybooks.push({
        id,
        trigger,
        rule: rule.slice(0, 240),
        confidence: Number(clamp(0.65 + Math.max(0, gain) * 0.4, 0.55, 0.95).toFixed(3)),
      });
    }
  }

  const meanUpliftGain =
    boundedTurns.length > 0 ? Number((totalGain / boundedTurns.length).toFixed(4)) : 0;

  const blockedReasons: string[] = [];
  if (candidatePlaybooks.length === 0) {
    blockedReasons.push('No counterfactual improvements exceeded threshold');
  }
  if (meanUpliftGain < MIN_UPLIFT_GAIN) {
    blockedReasons.push(`Mean counterfactual uplift ${meanUpliftGain} below ${MIN_UPLIFT_GAIN}`);
  }
  if (agencyReport.agencyScore < MIN_AGENCY_SCORE) {
    blockedReasons.push(
      `Human-Agency score ${agencyReport.agencyScore} below floor ${MIN_AGENCY_SCORE}`
    );
  }
  if (agencyReport.dependencyRisk > MAX_DEPENDENCY_RISK) {
    blockedReasons.push(
      `Dependency risk ${agencyReport.dependencyRisk} exceeds cap ${MAX_DEPENDENCY_RISK}`
    );
  }

  if (blockedReasons.length > 0) {
    return {
      promoted: false,
      persisted: false,
      suppressed: false,
      rupturesDetected,
      meanUpliftGain,
      agencyScore: agencyReport.agencyScore,
      dependencyRisk: agencyReport.dependencyRisk,
      blockedReasons,
      candidatePlaybooks,
    };
  }

  if (!db) {
    return {
      promoted: true,
      persisted: false,
      suppressed: false,
      rupturesDetected,
      meanUpliftGain,
      agencyScore: agencyReport.agencyScore,
      dependencyRisk: agencyReport.dependencyRisk,
      blockedReasons: [],
      candidatePlaybooks,
    };
  }

  const state = await loadUserCognitiveState(userId, db);
  const existingById = new Map(state.playbooks.map((p) => [p.id, p]));
  for (const pb of candidatePlaybooks) {
    existingById.set(pb.id, pb);
  }
  const mergedPlaybooks = [...existingById.values()].slice(-24);
  const saved = await saveUserCognitiveState(
    { ...state, updatedAtIso: nowIso, playbooks: mergedPlaybooks },
    db
  );

  return {
    promoted: true,
    persisted: saved.persisted,
    suppressed: false,
    rupturesDetected,
    meanUpliftGain,
    agencyScore: agencyReport.agencyScore,
    dependencyRisk: agencyReport.dependencyRisk,
    blockedReasons: [],
    candidatePlaybooks,
  };
}
