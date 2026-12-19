/**
 * Sentient Mind S2 — Continuous Global Workspace & Autobiographical Narrative
 *
 * Processes asynchronous life events between calls via merged KL-surprise gate
 * (#5460) and per-user cognitive state (#5495): decides whether to hold silence
 * under stress, record narrative continuity only, or queue one golden-moment
 * intention into `bogle_users/{uid}/frontier_cognitive/state`. Persists compact
 * chapter continuity under `bogle_users/{uid}/frontier_cognitive/narrative`
 * (sanitized with `cleanForFirestore`, auto-erased with `bogle_users/{uid}`).
 *
 * Strictly fail-closed on minor-held accounts (`backgroundHeld`).
 *
 * @module services/sentient-mind/global-workspace
 */

import type { Firestore } from '@google-cloud/firestore';
import {
  isValidUserId,
  loadUserCognitiveState,
  saveUserCognitiveState,
  type ProspectiveIntentionEntry,
} from '../cognitive-loop/index.js';
import { evaluateSurpriseGate } from '../sleep-consolidation/index.js';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { backgroundHeld } from '../../utils/minor-care-background-hold.js';

const ROOT_COLLECTION = 'bogle_users';
const SUB_COLLECTION = 'frontier_cognitive';
const NARRATIVE_DOC_ID = 'narrative';
const MAX_CHAPTERS = 12;
const MAX_TURNING_POINTS = 16;
const MAX_TENSIONS = 12;

export type WorkspaceEventKind =
  | 'calendar_conflict'
  | 'wearable_stress'
  | 'email_urgent'
  | 'finance_anomaly'
  | 'relationship_milestone'
  | 'goal_shift';

export interface WorkspaceEventInput {
  readonly kind: WorkspaceEventKind;
  readonly summary: string;
  readonly domain: string;
  readonly salience: number;
  readonly cueKeywords: readonly string[];
  readonly chapterTitle?: string;
  readonly unresolvedTension?: string;
  readonly nowIso?: string;
}

interface NarrativeChapter {
  readonly title: string;
  readonly domain: string;
  readonly lastTouchedIso: string;
}

interface AutobiographicalNarrative {
  readonly schemaVersion: 1;
  readonly updatedAtIso: string;
  readonly activeChapters: readonly NarrativeChapter[];
  readonly turningPoints: readonly string[];
  readonly unresolvedTensions: readonly string[];
}

interface WorkspaceSynthesisResult {
  readonly decision: 'hold_silence' | 'record_narrative_only' | 'queue_golden_moment';
  readonly skippedMinorHold: boolean;
  readonly persisted: boolean;
  readonly surpriseScore: number;
  readonly queuedIntentionId?: string;
  readonly narrative?: AutobiographicalNarrative;
}

const EVENT_PRIOR = {
  expectedDist: {
    calendar_conflict: 0.25,
    wearable_stress: 0.2,
    email_urgent: 0.25,
    finance_anomaly: 0.1,
    relationship_milestone: 0.1,
    goal_shift: 0.1,
  },
};

/** Closed server-authored intention prompts so raw event text never becomes a model directive. */
const INTENTION_PROMPT_BY_KIND: Record<WorkspaceEventKind, string> = {
  calendar_conflict: 'Offer to help protect focus around an upcoming schedule overlap.',
  wearable_stress: 'Keep pace gentle and check recovery bandwidth before proposing tasks.',
  email_urgent: 'Briefly check whether a time-sensitive thread needs triage.',
  finance_anomaly: 'Offer a calm, optional check-in on a recent financial change.',
  relationship_milestone: 'Acknowledge an important personal milestone warmly when natural.',
  goal_shift: 'Check in on current priorities and how recent shifts feel.',
};

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

function cleanText(v: string, maxLen: number): string {
  return v.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function normalizeNarrative(raw: unknown, nowIso: string): AutobiographicalNarrative {
  const rec =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const activeChapters = Array.isArray(rec.activeChapters)
    ? (rec.activeChapters as NarrativeChapter[]).slice(0, MAX_CHAPTERS)
    : [];
  const turningPoints = Array.isArray(rec.turningPoints)
    ? (rec.turningPoints as string[])
        .filter((s) => typeof s === 'string')
        .slice(0, MAX_TURNING_POINTS)
    : [];
  const unresolvedTensions = Array.isArray(rec.unresolvedTensions)
    ? (rec.unresolvedTensions as string[])
        .filter((s) => typeof s === 'string')
        .slice(0, MAX_TENSIONS)
    : [];
  return {
    schemaVersion: 1,
    updatedAtIso: typeof rec.updatedAtIso === 'string' ? rec.updatedAtIso : nowIso,
    activeChapters,
    turningPoints,
    unresolvedTensions,
  };
}

/**
 * Loads the user's compact autobiographical narrative arc. Fails closed for
 * minor-held accounts or invalid userIds.
 */
export async function loadAutobiographicalNarrative(
  userId: string,
  dbOverride?: Firestore | null
): Promise<AutobiographicalNarrative | null> {
  if (!isValidUserId(userId) || (await backgroundHeld(userId))) return null;
  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return null;
  const snap = await db
    .collection(ROOT_COLLECTION)
    .doc(userId)
    .collection(SUB_COLLECTION)
    .doc(NARRATIVE_DOC_ID)
    .get();
  if (!snap.exists) return null;
  return normalizeNarrative(snap.data(), new Date().toISOString());
}

/**
 * Evaluates an asynchronous life event in the user's Global Workspace, applying
 * stress-aware restraint and updating autobiographical continuity + golden-moment
 * prospective intentions. Fails closed for minor-held accounts.
 */
export async function processWorkspaceEvent(
  userId: string,
  event: WorkspaceEventInput,
  dbOverride?: Firestore | null
): Promise<WorkspaceSynthesisResult> {
  if (!isValidUserId(userId) || (await backgroundHeld(userId))) {
    return {
      decision: 'hold_silence',
      skippedMinorHold: true,
      persisted: false,
      surpriseScore: 0,
    };
  }

  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) {
    return {
      decision: 'hold_silence',
      skippedMinorHold: false,
      persisted: false,
      surpriseScore: 0,
    };
  }

  const nowIso = event.nowIso ?? new Date().toISOString();
  const salience = clamp01(event.salience);
  const summary = cleanText(event.summary, 220);
  const domain = cleanText(event.domain, 48) || 'general';

  const surprise = evaluateSurpriseGate(EVENT_PRIOR, {
    observedDist: {
      [event.kind]: 0.85,
      calendar_conflict: event.kind === 'calendar_conflict' ? 0.85 : 0.15,
    },
    explicitImportance: salience,
  });
  const surpriseScore = Number(clamp01(surprise.surpriseScore).toFixed(4));

  const state = await loadUserCognitiveState(userId, db);
  const highStress = state.fastState.stress >= 0.78;
  const urgentSalience = salience >= 0.85;

  let decision: 'hold_silence' | 'record_narrative_only' | 'queue_golden_moment';
  if (highStress && !urgentSalience) {
    decision = 'hold_silence';
  } else if (salience >= 0.65 || surprise.action === 'deep_encode') {
    decision = 'queue_golden_moment';
  } else {
    decision = 'record_narrative_only';
  }

  const narrativeRef = db
    .collection(ROOT_COLLECTION)
    .doc(userId)
    .collection(SUB_COLLECTION)
    .doc(NARRATIVE_DOC_ID);
  const prevSnap = await narrativeRef.get();
  const prev = normalizeNarrative(prevSnap.exists ? prevSnap.data() : null, nowIso);

  const chapterTitle = event.chapterTitle ? cleanText(event.chapterTitle, 80) : '';
  const chapters = chapterTitle
    ? [
        ...prev.activeChapters.filter((c) => c.title.toLowerCase() !== chapterTitle.toLowerCase()),
        { title: chapterTitle, domain, lastTouchedIso: nowIso },
      ].slice(-MAX_CHAPTERS)
    : prev.activeChapters;

  const turningPoints =
    salience >= 0.6 && summary
      ? [...prev.turningPoints.filter((t) => t !== summary), summary].slice(-MAX_TURNING_POINTS)
      : prev.turningPoints;

  const tension = event.unresolvedTension ? cleanText(event.unresolvedTension, 140) : '';
  const unresolvedTensions = tension
    ? [...prev.unresolvedTensions.filter((t) => t !== tension), tension].slice(-MAX_TENSIONS)
    : prev.unresolvedTensions;

  const nextNarrative: AutobiographicalNarrative = {
    schemaVersion: 1,
    updatedAtIso: nowIso,
    activeChapters: chapters,
    turningPoints,
    unresolvedTensions,
  };
  await narrativeRef.set(cleanForFirestore(nextNarrative), { merge: true });

  let queuedIntentionId: string | undefined;
  if (decision === 'queue_golden_moment' && summary) {
    queuedIntentionId = `gw-${event.kind}-${Date.parse(nowIso) || 0}`.slice(0, 64);
    const expiresAtIso = new Date(
      (Date.parse(nowIso) || Date.now()) + 48 * 3_600_000
    ).toISOString();
    const keywords = event.cueKeywords
      .map((k) => cleanText(k, 32).toLowerCase())
      .filter((k) => k.length > 0)
      .slice(0, 6);
    const entry: ProspectiveIntentionEntry = {
      id: queuedIntentionId,
      cueKeywords: keywords.length > 0 ? keywords : [domain.toLowerCase()],
      prompt: INTENTION_PROMPT_BY_KIND[event.kind],
      expiresAtIso,
      priority: Number(Math.max(0.5, salience).toFixed(3)),
    };
    const nextIntentions = [
      ...state.intentions.filter((i) => i.id !== queuedIntentionId),
      entry,
    ].slice(-24);
    await saveUserCognitiveState(
      { ...state, updatedAtIso: nowIso, intentions: nextIntentions },
      db
    );
  }

  return {
    decision,
    skippedMinorHold: false,
    persisted: true,
    surpriseScore,
    ...(queuedIntentionId ? { queuedIntentionId } : {}),
    narrative: nextNarrative,
  };
}
