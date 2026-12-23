/**
 * Per-User Frontier Cognitive State Store
 *
 * Stores compact Frontier 2027 cognitive beliefs under
 * `bogle_users/{uid}/frontier_cognitive/state` so recursive account deletion
 * of `bogle_users/{uid}` automatically erases all state.
 *
 * @module services/cognitive-loop/cognitive-store
 */

import type { Firestore } from '@google-cloud/firestore';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';

const SAFE_DOC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_PLAYBOOKS = 24;
const MAX_CAUTIONS = 16;
const MAX_INTENTIONS = 24;
const MAX_DECISION_RULES = 24;
const MAX_TEXT_LEN = 240;

export type CoachingStyleArm =
  | 'socratic_question'
  | 'direct_reframe'
  | 'micro_action'
  | 'warm_validation'
  | 'intentional_silence';

export interface CognitivePlaybookEntry {
  id: string;
  trigger: string;
  rule: string;
  confidence: number;
}

export interface ProspectiveIntentionEntry {
  id: string;
  cueKeywords: string[];
  prompt: string;
  expiresAtIso: string;
  priority: number;
}

export interface DecisionRuleEntry {
  id: string;
  domain: string;
  lesson: string;
  horizonDays: 30 | 90 | 365;
  regretRisk: number;
}

export interface UserCognitiveState {
  schemaVersion: 1;
  userId: string;
  updatedAtIso: string;
  lastSleepRunIso: string | null;
  slowBaseline: { energy: number; stress: number; cognitiveLoad: number };
  fastState: { energy: number; stress: number; cognitiveLoad: number };
  styleUplift: Record<CoachingStyleArm, number>;
  playbooks: CognitivePlaybookEntry[];
  cautions: string[];
  intentions: ProspectiveIntentionEntry[];
  decisionRules: DecisionRuleEntry[];
  nextDayBrief: string | null;
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5;
}

function clampSigned(value: number): number {
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
}

function sanitizeText(value: unknown, maxLen = MAX_TEXT_LEN): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, maxLen) : '';
}

function asObj(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function numOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function isValidUserId(userId: string): boolean {
  return SAFE_DOC_ID_RE.test(userId);
}

function createDefaultCognitiveState(userId: string, nowIso: string): UserCognitiveState {
  return {
    schemaVersion: 1,
    userId,
    updatedAtIso: nowIso,
    lastSleepRunIso: null,
    slowBaseline: { energy: 0.65, stress: 0.35, cognitiveLoad: 0.4 },
    fastState: { energy: 0.65, stress: 0.35, cognitiveLoad: 0.4 },
    styleUplift: {
      socratic_question: 0.15,
      direct_reframe: 0.1,
      micro_action: 0.2,
      warm_validation: 0.12,
      intentional_silence: 0.05,
    },
    playbooks: [],
    cautions: [],
    intentions: [],
    decisionRules: [],
    nextDayBrief: null,
  };
}

function normalizePlaybooks(raw: unknown): CognitivePlaybookEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, MAX_PLAYBOOKS)
    .map((item, idx) => {
      const p = asObj(item);
      return {
        id: sanitizeText(p.id, 64) || `pb-${idx + 1}`,
        trigger: sanitizeText(p.trigger, 120),
        rule: sanitizeText(p.rule, MAX_TEXT_LEN),
        confidence: clamp01(numOr(p.confidence, 0.6)),
      };
    })
    .filter((p) => p.trigger.length > 0 && p.rule.length > 0);
}

function normalizeIntentions(raw: unknown, nowIso: string): ProspectiveIntentionEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, MAX_INTENTIONS)
    .map((item, idx) => {
      const i = asObj(item);
      return {
        id: sanitizeText(i.id, 64) || `int-${idx + 1}`,
        cueKeywords: Array.isArray(i.cueKeywords)
          ? i.cueKeywords
              .slice(0, 8)
              .map((k) => sanitizeText(k, 48).toLowerCase())
              .filter((k) => k.length > 0)
          : [],
        prompt: sanitizeText(i.prompt, MAX_TEXT_LEN),
        expiresAtIso: sanitizeText(i.expiresAtIso, 40) || nowIso,
        priority: clamp01(numOr(i.priority, 0.5)),
      };
    })
    .filter((i) => i.cueKeywords.length > 0 && i.prompt.length > 0);
}

function normalizeDecisionRules(raw: unknown): DecisionRuleEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, MAX_DECISION_RULES)
    .map((item, idx) => {
      const d = asObj(item);
      const h = d.horizonDays;
      const horizonDays: 30 | 90 | 365 = h === 30 || h === 90 || h === 365 ? h : 90;
      return {
        id: sanitizeText(d.id, 64) || `dr-${idx + 1}`,
        domain: sanitizeText(d.domain, 48).toLowerCase() || 'general',
        lesson: sanitizeText(d.lesson, MAX_TEXT_LEN),
        horizonDays,
        regretRisk: clamp01(numOr(d.regretRisk, 0.5)),
      };
    })
    .filter((d) => d.lesson.length > 0);
}

function normalizeState(
  userId: string,
  raw: Record<string, unknown>,
  nowIso: string
): UserCognitiveState {
  const base = createDefaultCognitiveState(userId, nowIso);
  const slow = asObj(raw.slowBaseline);
  const fast = asObj(raw.fastState);
  const uplift = asObj(raw.styleUplift);

  return {
    schemaVersion: 1,
    userId,
    updatedAtIso: sanitizeText(raw.updatedAtIso, 40) || nowIso,
    lastSleepRunIso:
      typeof raw.lastSleepRunIso === 'string'
        ? sanitizeText(raw.lastSleepRunIso, 40) || null
        : null,
    slowBaseline: {
      energy: clamp01(numOr(slow.energy, base.slowBaseline.energy)),
      stress: clamp01(numOr(slow.stress, base.slowBaseline.stress)),
      cognitiveLoad: clamp01(numOr(slow.cognitiveLoad, base.slowBaseline.cognitiveLoad)),
    },
    fastState: {
      energy: clamp01(numOr(fast.energy, base.fastState.energy)),
      stress: clamp01(numOr(fast.stress, base.fastState.stress)),
      cognitiveLoad: clamp01(numOr(fast.cognitiveLoad, base.fastState.cognitiveLoad)),
    },
    styleUplift: {
      socratic_question: clampSigned(
        numOr(uplift.socratic_question, base.styleUplift.socratic_question)
      ),
      direct_reframe: clampSigned(numOr(uplift.direct_reframe, base.styleUplift.direct_reframe)),
      micro_action: clampSigned(numOr(uplift.micro_action, base.styleUplift.micro_action)),
      warm_validation: clampSigned(numOr(uplift.warm_validation, base.styleUplift.warm_validation)),
      intentional_silence: clampSigned(
        numOr(uplift.intentional_silence, base.styleUplift.intentional_silence)
      ),
    },
    playbooks: normalizePlaybooks(raw.playbooks),
    cautions: Array.isArray(raw.cautions)
      ? raw.cautions
          .slice(0, MAX_CAUTIONS)
          .map((c) => sanitizeText(c, MAX_TEXT_LEN))
          .filter((c) => c.length > 0)
      : [],
    intentions: normalizeIntentions(raw.intentions, nowIso),
    decisionRules: normalizeDecisionRules(raw.decisionRules),
    nextDayBrief:
      typeof raw.nextDayBrief === 'string'
        ? sanitizeText(raw.nextDayBrief, MAX_TEXT_LEN) || null
        : null,
  };
}

/**
 * The user's stored state, or null when nothing is stored (no database, no doc, or an
 * unreadable doc). Callers that must not act for a user who never used the loop read this.
 */
export async function loadStoredCognitiveState(
  userId: string,
  dbOverride?: Firestore | null
): Promise<UserCognitiveState | null> {
  if (!isValidUserId(userId)) {
    throw new Error('Invalid userId for cognitive state store');
  }
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return null;

  const snap = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('frontier_cognitive')
    .doc('state')
    .get();

  if (!snap.exists) return null;
  const data = snap.data();
  if (!data || typeof data !== 'object') return null;
  return normalizeState(userId, data as Record<string, unknown>, new Date().toISOString());
}

export async function loadUserCognitiveState(
  userId: string,
  dbOverride?: Firestore | null
): Promise<UserCognitiveState> {
  const stored = await loadStoredCognitiveState(userId, dbOverride);
  return stored ?? createDefaultCognitiveState(userId, new Date().toISOString());
}

export async function saveUserCognitiveState(
  state: UserCognitiveState,
  dbOverride?: Firestore | null
): Promise<{ persisted: boolean; state: UserCognitiveState }> {
  if (!isValidUserId(state.userId)) {
    throw new Error('Invalid userId for cognitive state store');
  }
  const nowIso = new Date().toISOString();
  const rawRecord: Record<string, unknown> = { ...state, updatedAtIso: nowIso };
  const normalized = normalizeState(state.userId, rawRecord, nowIso);
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return { persisted: false, state: normalized };

  await db
    .collection('bogle_users')
    .doc(normalized.userId)
    .collection('frontier_cognitive')
    .doc('state')
    .set(cleanForFirestore(normalized), { merge: true });
  return { persisted: true, state: normalized };
}
