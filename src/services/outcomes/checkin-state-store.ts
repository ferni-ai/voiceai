/**
 * Consent, cooldown, baseline, and per-call prompt state for the Life-Outcome micro check-in loop.
 * Persists minimal numeric state on `bogle_users/{uid}` and fails closed on missing or invalid data.
 *
 * @module services/outcomes/checkin-state-store
 */
import type { Firestore } from '@google-cloud/firestore';

import { getDb, safeSet } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';
import { LIFE_OUTCOMES_COLLECTION } from './life-outcome-ledger.js';

const log = createLogger({ module: 'checkin-state-store' });

const MAX_SESSIONS = 500;

export interface CheckinState {
  readonly consented: boolean;
  readonly lastCheckinAtMs: number | null;
  readonly lastCallHadCheckin: boolean;
  readonly priorCompositeBaseline?: number;
}

export interface CheckinPromptRecord {
  readonly promptedAtMs: number;
  readonly priorCompositeBaseline?: number;
}

const FAIL_CLOSED_STATE: CheckinState = {
  consented: false,
  lastCheckinAtMs: null,
  lastCallHadCheckin: false,
};

const promptedSessions = new Map<string, CheckinPromptRecord>();

function finitePositiveOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

function validBaseline(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 5 ? v : undefined;
}

/** Reads consent and micro-checkin cooldown state from `bogle_users/{uid}`. Fails closed. */
export async function readCheckinState(
  userId: string,
  db: Firestore | null = getDb()
): Promise<CheckinState> {
  if (!userId || !db) return FAIL_CLOSED_STATE;
  try {
    const snap = await db.collection(LIFE_OUTCOMES_COLLECTION).doc(userId).get();
    if (!snap?.exists) return FAIL_CLOSED_STATE;
    const data = snap.data() as Record<string, unknown> | undefined;
    if (!data || data.lifeOutcomeConsent !== true) return FAIL_CLOSED_STATE;
    const raw = (data.lifeOutcomeState ?? {}) as Record<string, unknown>;
    const priorCompositeBaseline = validBaseline(raw.priorCompositeBaseline);
    return {
      consented: true,
      lastCheckinAtMs: finitePositiveOrNull(raw.lastCheckinAtMs),
      lastCallHadCheckin: raw.lastCallHadCheckin === true,
      ...(priorCompositeBaseline !== undefined ? { priorCompositeBaseline } : {}),
    };
  } catch (error) {
    log.warn(
      {
        action: 'read_state_failed',
        errorKind: error instanceof Error ? error.name : typeof error,
      },
      'Failed to read life-outcome check-in state'
    );
    return FAIL_CLOSED_STATE;
  }
}

/** Persists updated cooldown and baseline state to `bogle_users/{uid}` using merge. */
export async function persistCheckinState(
  userId: string,
  update: {
    readonly lastCheckinAtMs: number | null;
    readonly lastCallHadCheckin: boolean;
    readonly priorCompositeBaseline?: number;
  },
  db: Firestore | null = getDb()
): Promise<boolean> {
  if (!userId || !db) return false;
  try {
    const lifeOutcomeState: Record<string, unknown> = {
      lastCheckinAtMs: update.lastCheckinAtMs,
      lastCallHadCheckin: update.lastCallHadCheckin,
    };
    if (validBaseline(update.priorCompositeBaseline) !== undefined) {
      lifeOutcomeState.priorCompositeBaseline = update.priorCompositeBaseline;
    }
    await safeSet(
      db.collection(LIFE_OUTCOMES_COLLECTION).doc(userId),
      { lifeOutcomeState },
      { merge: true }
    );
    return true;
  } catch (error) {
    log.warn(
      {
        action: 'persist_state_failed',
        errorKind: error instanceof Error ? error.name : typeof error,
      },
      'Failed to persist life-outcome check-in state'
    );
    return false;
  }
}

/** Records that a live call surfaced the 2-question micro check-in. Bounded in-process map. */
export function markCheckinPrompted(
  sessionId: string,
  priorCompositeBaseline?: number,
  nowMs: number = Date.now()
): void {
  if (!sessionId) return;
  if (promptedSessions.size >= MAX_SESSIONS) {
    const oldest = promptedSessions.keys().next().value;
    if (oldest !== undefined) promptedSessions.delete(oldest);
  }
  promptedSessions.set(sessionId, {
    promptedAtMs: nowMs,
    ...(validBaseline(priorCompositeBaseline) !== undefined ? { priorCompositeBaseline } : {}),
  });
}

/** Returns whether this session has already surfaced a micro check-in. */
export function hasCheckinPrompted(sessionId: string): boolean {
  return Boolean(sessionId && promptedSessions.has(sessionId));
}

/** Consumes and returns the prompt record for `sessionId`, if this call surfaced a check-in. */
export function takeCheckinSessionState(sessionId: string): CheckinPromptRecord | null {
  if (!sessionId) return null;
  const record = promptedSessions.get(sessionId) ?? null;
  promptedSessions.delete(sessionId);
  return record;
}
