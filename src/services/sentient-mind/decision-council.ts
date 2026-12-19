/**
 * Sentient Mind S3 — Test-Time-Compute Decision Council & Reversible Plan Blueprint
 *
 * Composes merged `evaluateEpistemicAntiSycophancy` (#5512) and
 * `solveLifeParetoFrontier` (#5520) to run multi-perspective deliberation on
 * high-stakes life decisions: ranks options by regret-adjusted expected value
 * and reversibility, produces a steel-manned counter-argument, returns a
 * reversible execution plan + 20-second voice brief, and persists the
 * deliberation record under `bogle_users/{uid}/frontier_cognitive/deliberations`
 * (never injecting caller-supplied text into cognitive-state model directives).
 *
 * Strictly fail-closed on server-verified recent crisis signals (`hadCrisisWithin`)
 * and minor/care holds (`backgroundHeld`).
 *
 * @module services/sentient-mind/decision-council
 */

import type { Firestore } from '@google-cloud/firestore';
import { isValidUserId } from '../cognitive-loop/index.js';
import { evaluateEpistemicAntiSycophancy } from '../epistemic-repair/index.js';
import { CRISIS_QUIET_DAYS, hadCrisisWithin } from '../human-transfer/crisis-signals.js';
import { solveLifeParetoFrontier, type LifeParetoInput } from '../life-pareto/index.js';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { backgroundHeld } from '../../utils/minor-care-background-hold.js';

const ROOT_COLLECTION = 'bogle_users';
const SUB_COLLECTION = 'frontier_cognitive';
const DELIBERATIONS_DOC = 'deliberations';
const MAX_DELIBERATIONS = 24;

export interface CouncilOptionInput {
  readonly id: string;
  readonly label: string;
  readonly expectedUpside: number;
  readonly downsideRisk: number;
  readonly reversible: boolean;
  readonly rollbackStep: string;
  readonly executionSteps: readonly string[];
}

export interface DecisionCouncilInput {
  readonly topic: string;
  readonly domain: string;
  readonly claimConfidence: number;
  readonly supportingEvidenceCount: number;
  readonly counterEvidenceCount: number;
  readonly stakes: number;
  readonly domainRegretRate: number;
  readonly horizonDays: 30 | 90 | 365;
  readonly options: readonly CouncilOptionInput[];
  readonly paretoInput?: LifeParetoInput;
  readonly nowIso?: string;
}

interface RankedCouncilOption {
  readonly id: string;
  readonly label: string;
  readonly regretAdjustedScore: number;
  readonly reversible: boolean;
  readonly rollbackStep: string;
  readonly executionSteps: readonly string[];
}

interface DecisionCouncilResult {
  readonly persisted: boolean;
  readonly suppressed: boolean;
  readonly deliberationId?: string;
  readonly sycophancyBlocked: boolean;
  readonly steelmanCounterpoint: string;
  readonly rankedOptions: readonly RankedCouncilOption[];
  readonly recommendedOption: RankedCouncilOption | null;
  readonly paretoRecommendedMove?: string;
  readonly voiceBrief: string;
}

function clamp(v: number, min: number, max: number): number {
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
}

function cleanText(v: string, maxLen: number): string {
  return v.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function scoreOption(opt: CouncilOptionInput, stakes: number): RankedCouncilOption {
  const upside = clamp(opt.expectedUpside, 0, 1);
  const downside = clamp(opt.downsideRisk, 0, 1);
  // High-stakes irreversible downside carries an explicit regret penalty.
  const irreversibilityPenalty = opt.reversible ? 0 : 0.22 * stakes;
  const reversibilityBonus = opt.reversible ? 0.1 : 0;
  const score = Number(
    clamp(upside - 0.85 * downside - irreversibilityPenalty + reversibilityBonus, -1, 1).toFixed(4)
  );
  return {
    id: cleanText(opt.id, 48) || 'opt',
    label: cleanText(opt.label, 120),
    regretAdjustedScore: score,
    reversible: opt.reversible,
    rollbackStep: cleanText(opt.rollbackStep, 180),
    executionSteps: opt.executionSteps
      .slice(0, 5)
      .map((s) => cleanText(s, 140))
      .filter(Boolean),
  };
}

/**
 * Runs multi-perspective test-time deliberation for a high-stakes decision and
 * persists the bounded deliberation record under `frontier_cognitive/deliberations`
 * (never writing `decisionRules` or caller-supplied text into `frontier_cognitive/state`).
 * Fails closed on server-verified crisis signals (`hadCrisisWithin`) and minor/care
 * holds (`backgroundHeld`).
 */
export async function runDecisionCouncil(
  userId: string,
  input: DecisionCouncilInput,
  dbOverride?: Firestore | null
): Promise<DecisionCouncilResult> {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const parsedNow = Date.parse(nowIso);
  const now = Number.isFinite(parsedNow) ? new Date(parsedNow) : new Date();
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;

  if (
    !isValidUserId(userId) ||
    (await backgroundHeld(userId)) ||
    (db !== null && (await hadCrisisWithin(db, userId, CRISIS_QUIET_DAYS, now)))
  ) {
    return {
      persisted: false,
      suppressed: true,
      sycophancyBlocked: false,
      steelmanCounterpoint: '',
      rankedOptions: [],
      recommendedOption: null,
      voiceBrief: '',
    };
  }

  const stakes = clamp(input.stakes, 0, 1);
  const epistemic = evaluateEpistemicAntiSycophancy({
    claimConfidence: clamp(input.claimConfidence, 0, 1),
    supportingEvidenceCount: Math.max(0, Math.floor(input.supportingEvidenceCount)),
    counterEvidenceCount: Math.max(0, Math.floor(input.counterEvidenceCount)),
    stakes,
    domainRegretRate: clamp(input.domainRegretRate, 0, 1),
    candidateAgreement: 0.85,
    candidateFalsification: input.counterEvidenceCount > 0 ? 0.55 : 0.1,
  });

  const rankedOptions = input.options
    .slice(0, 6)
    .map((o) => scoreOption(o, stakes))
    .sort((a, b) => b.regretAdjustedScore - a.regretAdjustedScore);
  const recommendedOption = rankedOptions[0] ?? null;

  let paretoRecommendedMove: string | undefined;
  if (input.paretoInput) {
    const pareto = solveLifeParetoFrontier(input.paretoInput);
    if (pareto.recommendedMove) {
      paretoRecommendedMove = pareto.recommendedMove.label;
    }
  }

  const topic = cleanText(input.topic, 120);
  const domain = cleanText(input.domain, 48) || 'general';
  const steelmanCounterpoint = epistemic.sycophancyBlocked
    ? epistemic.calibratedFrictionDirective
    : `Evidence looks balanced on "${topic}"; verify the top assumption before committing.`;

  const voiceBrief = recommendedOption
    ? `${epistemic.sycophancyBlocked ? 'Hold on—worth stress-testing one assumption first. ' : ''}Best regret-minimized move on ${topic}: ${recommendedOption.label}${recommendedOption.reversible ? ' (reversible)' : ''}. Rollback path: ${recommendedOption.rollbackStep}.`.slice(
        0,
        280
      )
    : `No viable options ranked for ${topic}.`;

  if (!db) {
    return {
      persisted: false,
      suppressed: false,
      sycophancyBlocked: epistemic.sycophancyBlocked,
      steelmanCounterpoint,
      rankedOptions,
      recommendedOption,
      ...(paretoRecommendedMove ? { paretoRecommendedMove } : {}),
      voiceBrief,
    };
  }

  const deliberationId = `dc-${Date.parse(nowIso) || Date.now()}`.slice(0, 48);
  const docRef = db
    .collection(ROOT_COLLECTION)
    .doc(userId)
    .collection(SUB_COLLECTION)
    .doc(DELIBERATIONS_DOC);
  const prevSnap = await docRef.get();
  const prevRaw = prevSnap.exists ? (prevSnap.data() as Record<string, unknown> | undefined) : null;
  const prevItems = Array.isArray(prevRaw?.items) ? (prevRaw.items as unknown[]) : [];
  const nextRecord = {
    id: deliberationId,
    topic,
    domain,
    horizonDays: input.horizonDays,
    sycophancyBlocked: epistemic.sycophancyBlocked,
    recommendedOptionId: recommendedOption?.id ?? null,
    voiceBrief,
    createdAtIso: nowIso,
  };
  await docRef.set(
    cleanForFirestore({
      items: [...prevItems, nextRecord].slice(-MAX_DELIBERATIONS),
      updatedAtIso: nowIso,
    }),
    { merge: true }
  );

  return {
    persisted: true,
    suppressed: false,
    deliberationId,
    sycophancyBlocked: epistemic.sycophancyBlocked,
    steelmanCounterpoint,
    rankedOptions,
    recommendedOption,
    ...(paretoRecommendedMove ? { paretoRecommendedMove } : {}),
    voiceBrief,
  };
}
