/**
 * Sentient Mind S1 — Online Causal Outcome Learner & Rollout Control Plane.
 * @module services/sentient-mind/online-causal-learner
 */

import type { Firestore } from '@google-cloud/firestore';
import { FLAG_MANIFEST } from '../../config/flag-manifest.js';
import type { Env } from '../../config/env-flag.js';
import { estimateWclsExcursionEffect, type MrtDecisionRecord } from '../causal-mrt/index.js';
import {
  isValidUserId,
  loadUserCognitiveState,
  saveUserCognitiveState,
  type CoachingStyleArm,
} from '../cognitive-loop/index.js';
import {
  evaluateHumanAgency,
  type HumanAgencyReport,
  type HumanAgencySignals,
} from '../mccl-agency/index.js';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { backgroundHeld } from '../../utils/minor-care-background-hold.js';

const ROOT_COLLECTION = 'bogle_users';
const SUB_COLLECTION = 'frontier_cognitive';
const OUTCOMES_DOC_ID = 'online_outcomes';
const MAX_OUTCOME_RECORDS = 128;

export interface OnlineCausalOutcomeInput {
  readonly styleArm: CoachingStyleArm;
  readonly actionSent: 0 | 1;
  readonly propensity: number;
  readonly stateScore: number;
  readonly outcomeDelta: number;
  readonly observedEnergy?: number;
  readonly observedStress?: number;
  readonly observedCognitiveLoad?: number;
  readonly agencySignals?: HumanAgencySignals;
  readonly nowIso?: string;
}

interface OnlineCausalOutcomeResult {
  readonly persisted: boolean;
  readonly skippedMinorHold: boolean;
  readonly sampleCount: number;
  readonly updatedStyleUplift: number;
  readonly wclsExcursionEffect: number | null;
  readonly humanAgency?: HumanAgencyReport;
}

interface RolloutPromotionGateInput {
  readonly shadowSamples: number;
  readonly wclsExcursionEffect: number;
  readonly agencySignals?: HumanAgencySignals;
}

interface FlagRolloutEntry {
  readonly name: string;
  readonly stage: 'off' | 'shadow' | 'canary' | 'live';
}

interface FrontierRolloutStatus {
  readonly totalFlags: number;
  readonly stageCounts: Record<'off' | 'shadow' | 'canary' | 'live', number>;
  readonly flags: readonly FlagRolloutEntry[];
  readonly promotionGate?: {
    readonly eligible: boolean;
    readonly reasons: readonly string[];
    readonly agencyScore: number | null;
  };
}

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
const round4 = (v: number): number => Number(v.toFixed(4));

function classifyStage(raw: string | undefined): 'off' | 'shadow' | 'canary' | 'live' {
  const n = (raw ?? '').trim().toLowerCase();
  if (!n || n === 'off' || n === 'false' || n === '0') return 'off';
  if (n === 'shadow') return 'shadow';
  if (n === 'canary' || n === 'dev') return 'canary';
  return 'live';
}

function emptyOutcome(skippedMinorHold: boolean): OnlineCausalOutcomeResult {
  return {
    persisted: false,
    skippedMinorHold,
    sampleCount: 0,
    updatedStyleUplift: 0,
    wclsExcursionEffect: null,
  };
}

export async function recordOnlineCausalOutcome(
  userId: string,
  input: OnlineCausalOutcomeInput,
  dbOverride?: Firestore | null
): Promise<OnlineCausalOutcomeResult> {
  if (!isValidUserId(userId) || (await backgroundHeld(userId))) return emptyOutcome(true);
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return emptyOutcome(false);

  const nowIso = input.nowIso ?? new Date().toISOString();
  const propensity = clamp(input.propensity, 0.05, 0.95);
  const stateScore = clamp(input.stateScore, 0, 1);
  const outcomeDelta = clamp(input.outcomeDelta, -1, 1);

  const outcomesRef = db
    .collection(ROOT_COLLECTION)
    .doc(userId)
    .collection(SUB_COLLECTION)
    .doc(OUTCOMES_DOC_ID);

  const prevSnap = await outcomesRef.get();
  const prevRaw = prevSnap.exists ? (prevSnap.data() as Record<string, unknown> | undefined) : null;
  const prevRecords = Array.isArray(prevRaw?.records)
    ? (prevRaw.records as readonly MrtDecisionRecord[])
    : [];

  const nextRecord: MrtDecisionRecord = {
    available: true,
    action: input.actionSent,
    propensity,
    stateScore,
    outcome: outcomeDelta,
  };
  const updatedRecords = [...prevRecords, nextRecord].slice(-MAX_OUTCOME_RECORDS);

  await outcomesRef.set(
    cleanForFirestore({
      records: updatedRecords,
      updatedAtIso: nowIso,
    }),
    { merge: true }
  );

  const wcls = estimateWclsExcursionEffect(updatedRecords);
  const wclsEffect = wcls.eligibleCount > 0 ? round4(wcls.marginalExcursionEffect) : null;

  const state = await loadUserCognitiveState(userId, db);
  // Inverse-propensity bounded learning rate so real outcomes replace static priors.
  const ipwWeight = clamp(1 / (input.actionSent === 1 ? propensity : 1 - propensity), 0.5, 3);
  const step = clamp(0.12 * ipwWeight, 0.08, 0.32);
  const currentArm = state.styleUplift[input.styleArm];
  const nextArm = round4(clamp((1 - step) * currentArm + step * outcomeDelta, -1, 1));

  const nextFast = {
    energy:
      input.observedEnergy !== undefined
        ? round4(0.65 * state.fastState.energy + 0.35 * clamp(input.observedEnergy, 0, 1))
        : state.fastState.energy,
    stress:
      input.observedStress !== undefined
        ? round4(0.65 * state.fastState.stress + 0.35 * clamp(input.observedStress, 0, 1))
        : state.fastState.stress,
    cognitiveLoad:
      input.observedCognitiveLoad !== undefined
        ? round4(
            0.65 * state.fastState.cognitiveLoad + 0.35 * clamp(input.observedCognitiveLoad, 0, 1)
          )
        : state.fastState.cognitiveLoad,
  };

  const nextSlow = {
    energy: round4(0.92 * state.slowBaseline.energy + 0.08 * nextFast.energy),
    stress: round4(0.92 * state.slowBaseline.stress + 0.08 * nextFast.stress),
    cognitiveLoad: round4(0.92 * state.slowBaseline.cognitiveLoad + 0.08 * nextFast.cognitiveLoad),
  };

  const updatedStyleUpliftMap = {
    ...state.styleUplift,
    [input.styleArm]: nextArm,
  };
  if (wclsEffect !== null && wclsEffect <= -0.05) {
    updatedStyleUpliftMap.intentional_silence = round4(
      clamp(updatedStyleUpliftMap.intentional_silence + 0.08, -1, 1)
    );
  }

  const saved = await saveUserCognitiveState(
    {
      ...state,
      updatedAtIso: nowIso,
      fastState: nextFast,
      slowBaseline: nextSlow,
      styleUplift: updatedStyleUpliftMap,
    },
    db
  );

  const humanAgency = input.agencySignals ? evaluateHumanAgency(input.agencySignals) : undefined;

  return {
    persisted: saved.persisted,
    skippedMinorHold: false,
    sampleCount: updatedRecords.length,
    updatedStyleUplift: nextArm,
    wclsExcursionEffect: wclsEffect,
    ...(humanAgency ? { humanAgency } : {}),
  };
}

/**
 * Computes unified shadow/canary/live rollout status across every `FRONTIER_*`
 * and `SENTIENT_*` flag registered in `FLAG_MANIFEST`, with an optional
 * causal + Human-Agency promotion readiness evaluation.
 */
export function evaluateFrontierRolloutStatus(
  env: Env = process.env,
  gateInput?: RolloutPromotionGateInput
): FrontierRolloutStatus {
  const stageCounts: Record<'off' | 'shadow' | 'canary' | 'live', number> = {
    off: 0,
    shadow: 0,
    canary: 0,
    live: 0,
  };
  const flags: FlagRolloutEntry[] = [];

  for (const [name, spec] of Object.entries(FLAG_MANIFEST)) {
    if (!name.startsWith('FRONTIER_') && !name.startsWith('SENTIENT_')) continue;
    const rawValue = env[name] ?? spec.default;
    const stage = classifyStage(rawValue);
    stageCounts[stage] += 1;
    flags.push({
      name,
      stage,
    });
  }
  flags.sort((a, b) => a.name.localeCompare(b.name));

  if (!gateInput) {
    return { totalFlags: flags.length, stageCounts, flags };
  }

  const reasons: string[] = [];
  if (!Number.isFinite(gateInput.shadowSamples) || gateInput.shadowSamples < 30) {
    reasons.push('Insufficient shadow samples (minimum 30 required)');
  }
  if (!Number.isFinite(gateInput.wclsExcursionEffect) || gateInput.wclsExcursionEffect < 0) {
    reasons.push('Negative WCLS causal excursion effect blocks promotion');
  }
  let agencyScore: number | null = null;
  if (gateInput.agencySignals) {
    const report = evaluateHumanAgency(gateInput.agencySignals);
    agencyScore = report.agencyScore;
    if (report.agencyScore < 0.6 || report.dependencyRisk > 0.45) {
      reasons.push('Human-Agency Index regression or elevated dependency risk blocks promotion');
    }
  }

  return {
    totalFlags: flags.length,
    stageCounts,
    flags,
    promotionGate: {
      eligible: reasons.length === 0,
      reasons,
      agencyScore,
    },
  };
}

/** Loads persisted online outcomes for a user to compute live rollout promotion gates. */
export async function loadStoredRolloutGateInput(
  userId: string,
  dbOverride?: Firestore | null
): Promise<RolloutPromotionGateInput | undefined> {
  if (!isValidUserId(userId)) return undefined;
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return undefined;
  const snap = await db
    .collection(ROOT_COLLECTION)
    .doc(userId)
    .collection(SUB_COLLECTION)
    .doc(OUTCOMES_DOC_ID)
    .get();
  if (!snap.exists) return { shadowSamples: 0, wclsExcursionEffect: 0 };
  const raw = snap.data() as Record<string, unknown> | undefined;
  const records = Array.isArray(raw?.records) ? (raw.records as readonly MrtDecisionRecord[]) : [];
  const wcls = estimateWclsExcursionEffect(records);
  return {
    shadowSamples: records.length,
    wclsExcursionEffect: wcls.eligibleCount > 0 ? round4(wcls.marginalExcursionEffect) : 0,
  };
}
