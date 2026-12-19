/**
 * Sentient Mind S5 — Belief Sovereignty, Barge-In Ring Buffer & Semantic Turn Cues
 *
 * 1. Transparent user belief sovereignty (`inspectUserBeliefs` / `forgetUserBelief`)
 *    over `bogle_users/{uid}/frontier_cognitive/*` (state, narrative, deliberations,
 *    online_outcomes, nightly_inputs).
 * 2. Bounded per-session barge-in ring buffer (`recordSessionBargeIn` /
 *    `countRecentBargeIns`) for real live interruption telemetry.
 * 3. Continuous feature-based semantic turn scorer (`scoreSemanticTurnCues`)
 *    replacing brittle single-regex withdrawal / conviction heuristics.
 *
 * @module services/sentient-mind/belief-sovereignty
 */

import type { Firestore } from '@google-cloud/firestore';
import {
  isValidUserId,
  loadUserCognitiveState,
  saveUserCognitiveState,
} from '../cognitive-loop/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';

const ROOT_COLLECTION = 'bogle_users';
const SUB_COLLECTION = 'frontier_cognitive';
const MAX_TRACKED_SESSIONS = 256;
const MAX_TIMESTAMPS_PER_SESSION = 16;

const sessionBargeIns = new Map<string, number[]>();

export type ForgetTarget =
  | { readonly scope: 'all' }
  | {
      readonly scope: 'item';
      readonly kind: 'playbook' | 'intention' | 'decisionRule' | 'caution';
      readonly id: string;
    };

interface UserBeliefsSnapshot {
  readonly userId: string;
  readonly updatedAtIso: string;
  readonly playbooks: readonly { id: string; trigger: string; rule: string; confidence: number }[];
  readonly cautions: readonly string[];
  readonly intentions: readonly { id: string; prompt: string; expiresAtIso: string }[];
  readonly decisionRules: readonly { id: string; domain: string; lesson: string }[];
  readonly styleUplift: Record<string, number>;
  readonly narrativeChapterCount: number;
  readonly deliberationCount: number;
  readonly outcomeCount: number;
  readonly voiceSummary: string;
}

interface SemanticTurnCues {
  readonly withdrawalScore: number;
  readonly warmCloseScore: number;
  readonly highStakesConvictionScore: number;
  readonly hedgeDensity: number;
  readonly replyLengthRatio: number;
}

const WITHDRAWAL_TOKENS = new Set([
  'sure',
  'fine',
  'ok',
  'okay',
  'whatever',
  'nevermind',
  'got',
  'it',
  'thanks',
  'all',
  'good',
]);
const WARM_MARKERS = new Set(['appreciate', 'helpful', 'awesome', 'love', 'great', 'grateful']);
const CONVICTION_TOKENS = new Set(['definitely', 'guaranteed', 'certain', '100%', 'decided']);
const STAKES_TOKENS = new Set(['quit', 'resign', 'invest', 'savings', 'lease', 'offer', 'sell']);
const HEDGE_TOKENS = new Set(['maybe', 'might', 'risk', 'downside', 'unless', 'tradeoff', 'if']);

function round4(v: number): number {
  return Number(Math.max(0, Math.min(1, v)).toFixed(4));
}

function normalizeBargeInKey(userId: string, sessionId: string): string {
  const u = userId.trim().slice(0, 64);
  const s = sessionId.trim().slice(0, 128);
  return u && s ? `${u}:${s}` : '';
}

/** Records a live caller barge-in timestamp in a bounded per-member, per-session ring buffer. */
export function recordSessionBargeIn(
  userId: string,
  sessionId: string,
  nowMs = Date.now()
): number {
  const key = normalizeBargeInKey(userId, sessionId);
  if (!key) return 0;
  if (!sessionBargeIns.has(key) && sessionBargeIns.size >= MAX_TRACKED_SESSIONS) {
    const oldest = sessionBargeIns.keys().next().value;
    if (oldest !== undefined) sessionBargeIns.delete(oldest);
  }
  const prev = sessionBargeIns.get(key) ?? [];
  const next = [...prev, nowMs].slice(-MAX_TIMESTAMPS_PER_SESSION);
  sessionBargeIns.set(key, next);
  return next.length;
}

/** Counts caller barge-ins within the rolling window (default 90 seconds) scoped by user + session. */
export function countRecentBargeIns(
  userId: string,
  sessionId: string,
  nowMs = Date.now(),
  windowMs = 90_000
): number {
  const key = normalizeBargeInKey(userId, sessionId);
  if (!key) return 0;
  const list = sessionBargeIns.get(key);
  if (!list || list.length === 0) return 0;
  const cutoff = nowMs - Math.max(1_000, windowMs);
  const recent = list.filter((ts) => ts >= cutoff);
  if (recent.length === 0) {
    sessionBargeIns.delete(key);
  } else if (recent.length !== list.length) {
    sessionBargeIns.set(key, recent);
  }
  return Math.min(10, recent.length);
}

/**
 * Continuous feature-based turn cue scorer for withdrawal, warm close,
 * high-stakes conviction, and hedging density.
 */
export function scoreSemanticTurnCues(
  utterance: string,
  priorTurnLengths: readonly number[] = [],
  vocalValence = 0
): SemanticTurnCues {
  const trimmed = utterance.trim();
  const tokens = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9%\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const count = tokens.length;

  const meanPrior =
    priorTurnLengths.length > 0
      ? priorTurnLengths.reduce((s, n) => s + Math.max(0, n), 0) / priorTurnLengths.length
      : 0;
  const replyLengthRatio =
    meanPrior >= 12 ? Math.max(0.05, Math.min(2, trimmed.length / meanPrior)) : 1;

  const withdrawalHits = tokens.filter((t) => WITHDRAWAL_TOKENS.has(t)).length;
  const warmHits = tokens.filter((t) => WARM_MARKERS.has(t)).length;
  const convictionHits = tokens.filter((t) => CONVICTION_TOKENS.has(t)).length;
  const stakesHits = tokens.filter((t) => STAKES_TOKENS.has(t)).length;
  const hedgeHits = tokens.filter((t) => HEDGE_TOKENS.has(t)).length;

  const curtRatio = count > 0 && count <= 5 ? withdrawalHits / count : 0;
  const valencePenalty = vocalValence > 0.2 ? 0.5 : 0;
  const withdrawalScore = round4(
    Math.max(0, 0.55 * curtRatio + 0.45 * Math.max(0, 1 - replyLengthRatio) - valencePenalty)
  );
  const warmCloseScore = round4(
    (warmHits > 0 ? 0.5 : 0) + (vocalValence > 0.25 ? 0.45 * Math.min(1, vocalValence) : 0)
  );
  const hedgeDensity = count > 0 ? round4(hedgeHits / Math.max(3, count / 4)) : 0;
  const highStakesConvictionScore = round4(
    (convictionHits > 0 ? 0.45 : 0) +
      (stakesHits > 0 ? 0.45 : 0) +
      (stakesHits > 1 ? 0.1 : 0) -
      0.4 * hedgeDensity
  );

  return {
    withdrawalScore,
    warmCloseScore,
    highStakesConvictionScore,
    hedgeDensity,
    replyLengthRatio: Number(replyLengthRatio.toFixed(4)),
  };
}

/** Returns a transparent snapshot of all beliefs Ferni holds for `userId`. */
export async function inspectUserBeliefs(
  userId: string,
  dbOverride?: Firestore | null
): Promise<UserBeliefsSnapshot | null> {
  if (!isValidUserId(userId)) return null;
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return null;

  const state = await loadUserCognitiveState(userId, db);
  const base = db.collection(ROOT_COLLECTION).doc(userId).collection(SUB_COLLECTION);
  const [narrativeSnap, delibSnap, outcomesSnap] = await Promise.all([
    base.doc('narrative').get(),
    base.doc('deliberations').get(),
    base.doc('online_outcomes').get(),
  ]);

  const narrativeData = narrativeSnap.exists
    ? (narrativeSnap.data() as Record<string, unknown>)
    : null;
  const delibData = delibSnap.exists ? (delibSnap.data() as Record<string, unknown>) : null;
  const outcomesData = outcomesSnap.exists
    ? (outcomesSnap.data() as Record<string, unknown>)
    : null;

  const narrativeChapterCount = Array.isArray(narrativeData?.activeChapters)
    ? narrativeData.activeChapters.length
    : 0;
  const deliberationCount = Array.isArray(delibData?.items) ? delibData.items.length : 0;
  const outcomeCount = Array.isArray(outcomesData?.records) ? outcomesData.records.length : 0;

  return {
    userId,
    updatedAtIso: state.updatedAtIso,
    playbooks: state.playbooks,
    cautions: state.cautions,
    intentions: state.intentions.map((i) => ({
      id: i.id,
      prompt: i.prompt,
      expiresAtIso: i.expiresAtIso,
    })),
    decisionRules: state.decisionRules.map((r) => ({
      id: r.id,
      domain: r.domain,
      lesson: r.lesson,
    })),
    styleUplift: { ...state.styleUplift },
    narrativeChapterCount,
    deliberationCount,
    outcomeCount,
    voiceSummary: `Holding ${state.playbooks.length} playbooks, ${state.intentions.length} upcoming reminders, ${state.decisionRules.length} decision lessons, and ${narrativeChapterCount} life chapters.`,
  };
}

/** Surgically removes one belief item or erases all `frontier_cognitive` docs for `userId`. */
export async function forgetUserBelief(
  userId: string,
  target: ForgetTarget,
  dbOverride?: Firestore | null
): Promise<{ erased: boolean; removedCount: number }> {
  if (!isValidUserId(userId)) return { erased: false, removedCount: 0 };
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return { erased: false, removedCount: 0 };

  if (target.scope === 'all') {
    const base = db.collection(ROOT_COLLECTION).doc(userId).collection(SUB_COLLECTION);
    const docRefs = await base.listDocuments();
    await Promise.all(docRefs.map((ref) => ref.delete()));
    return { erased: true, removedCount: docRefs.length };
  }

  const state = await loadUserCognitiveState(userId, db);
  let removed: number;
  const next = { ...state };
  if (target.kind === 'playbook') {
    next.playbooks = state.playbooks.filter((p) => p.id !== target.id);
    removed = state.playbooks.length - next.playbooks.length;
  } else if (target.kind === 'intention') {
    next.intentions = state.intentions.filter((i) => i.id !== target.id);
    removed = state.intentions.length - next.intentions.length;
  } else if (target.kind === 'decisionRule') {
    next.decisionRules = state.decisionRules.filter((r) => r.id !== target.id);
    removed = state.decisionRules.length - next.decisionRules.length;
  } else {
    next.cautions = state.cautions.filter((c) => c !== target.id);
    removed = state.cautions.length - next.cautions.length;
  }

  if (removed > 0) {
    await saveUserCognitiveState(next, db);
  }
  return { erased: removed > 0, removedCount: removed };
}
