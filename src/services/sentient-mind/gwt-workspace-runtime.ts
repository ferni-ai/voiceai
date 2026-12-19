/**
 * Continuous Global Workspace Runtime (Firestore Persistence + Live Hooks)
 *
 * Bridges real production producers (`ambientMode.handleSync`) and live LLM
 * context consumers (`buildAmbientModeInjection`) with the Global Workspace
 * Theory competition engine (`gwt-competition.ts`).
 *
 * Stores per-user working consciousness snapshots under
 * `bogle_users/{uid}/frontier_cognitive/gwt_workspace` (sanitized with
 * `cleanForFirestore`, auto-erased on recursive `bogle_users/{uid}` deletion).
 *
 * Strictly gated behind `SENTIENT_GWT_CONTINUOUS_MIND` (default `off`) and
 * fail-closed on minor-held accounts (`backgroundHeld`).
 *
 * @module services/sentient-mind/gwt-workspace-runtime
 */

import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import { getAmbientPreferences } from '../ambient-mode/ambient-state-manager.js';
import type { AmbientSyncRequest } from '../ambient-mode/types.js';
import {
  isValidUserId,
  loadUserCognitiveState,
  saveUserCognitiveState,
  type ProspectiveIntentionEntry,
} from '../cognitive-loop/index.js';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { backgroundHeld } from '../../utils/minor-care-background-hold.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  competeInGlobalWorkspace,
  formatGlobalWorkspacePrompt,
  type GlobalWorkspaceSnapshot,
} from './gwt-competition.js';

const log = createLogger({ module: 'GwtWorkspaceRuntime' });
const ROOT_COLLECTION = 'bogle_users';
const SUB_COLLECTION = 'frontier_cognitive';
const WORKSPACE_DOC_ID = 'gwt_workspace';

function isSnapshot(raw: unknown): raw is GlobalWorkspaceSnapshot {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return r.schemaVersion === 1 && typeof r.updatedAtIso === 'string';
}

/**
 * Feeds a real `AmbientSyncRequest` into the user's Continuous Global Workspace,
 * runs GWT specialist competition + lateral inhibition, persists the updated
 * snapshot, and promotes an ignited thought into `frontier_cognitive/state.intentions`.
 */
export async function feedAmbientSyncToGlobalWorkspace(
  request: AmbientSyncRequest,
  dbOverride?: Firestore | null,
  env: Env = process.env,
  nowIso = new Date().toISOString()
): Promise<GlobalWorkspaceSnapshot | null> {
  if (!flagOn('SENTIENT_GWT_CONTINUOUS_MIND', env)) return null;
  const { userId } = request;
  if (!isValidUserId(userId) || (await backgroundHeld(userId))) return null;

  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return null;

  try {
    const wsRef = db
      .collection(ROOT_COLLECTION)
      .doc(userId)
      .collection(SUB_COLLECTION)
      .doc(WORKSPACE_DOC_ID);
    const [priorSnap, cogState] = await Promise.all([
      wsRef.get(),
      loadUserCognitiveState(userId, db),
    ]);
    const priorSnapshot =
      priorSnap.exists && isSnapshot(priorSnap.data())
        ? (priorSnap.data() as GlobalWorkspaceSnapshot)
        : null;

    const nextSnapshot = competeInGlobalWorkspace({
      ambientState: request.state,
      stress: cogState.fastState.stress,
      energy: cogState.fastState.energy,
      cognitiveLoad: cogState.fastState.cognitiveLoad,
      activeIntentions: cogState.intentions,
      priorSnapshot,
      nowIso,
    });

    await wsRef.set(cleanForFirestore(nextSnapshot), { merge: true });

    // Promote an ignited non-goal thought into prospective intentions for live calls
    if (nextSnapshot.ignited && nextSnapshot.ignited.specialist !== 'goal') {
      const expiresAtIso = new Date(
        (Date.parse(nowIso) || Date.now()) + 24 * 3_600_000
      ).toISOString();
      const entry: ProspectiveIntentionEntry = {
        id: `gwt-${nextSnapshot.ignited.id}`.slice(0, 64),
        cueKeywords: [...nextSnapshot.ignited.cueKeywords].slice(0, 6),
        prompt: nextSnapshot.ignited.summary.slice(0, 220),
        expiresAtIso,
        priority: Number(Math.max(0.5, nextSnapshot.ignited.ignitionEnergy).toFixed(3)),
      };
      const nextIntentions = [...cogState.intentions.filter((i) => i.id !== entry.id), entry].slice(
        -24
      );
      await saveUserCognitiveState(
        { ...cogState, updatedAtIso: nowIso, intentions: nextIntentions },
        db
      );
    }

    return nextSnapshot;
  } catch (err) {
    log.warn(
      { userId, error: err instanceof Error ? err.message : 'unknown' },
      'Global Workspace sync evaluation failed'
    );
    return null;
  }
}

/**
 * Loads the user's current Global Workspace continuity cue for live LLM context
 * injection (`buildAmbientModeInjection`). Returns `''` when off, minor-held,
 * empty, or stale.
 */
export async function loadGlobalWorkspaceContinuity(
  userId: string,
  dbOverride?: Firestore | null,
  env: Env = process.env,
  nowMs = Date.now()
): Promise<string> {
  if (!flagOn('SENTIENT_GWT_CONTINUOUS_MIND', env)) return '';
  if (!isValidUserId(userId) || (await backgroundHeld(userId))) return '';

  const prefs = await getAmbientPreferences(userId);
  if (prefs?.enabled !== true) return '';

  const db = dbOverride === undefined ? getFirestoreDb() : dbOverride;
  if (!db) return '';

  try {
    const snap = await db
      .collection(ROOT_COLLECTION)
      .doc(userId)
      .collection(SUB_COLLECTION)
      .doc(WORKSPACE_DOC_ID)
      .get();
    if (!snap.exists) return '';
    const data = snap.data();
    if (!isSnapshot(data)) return '';
    return formatGlobalWorkspacePrompt(data, nowMs);
  } catch (err) {
    log.warn(
      { userId, error: err instanceof Error ? err.message : 'unknown' },
      'Global Workspace continuity read failed'
    );
    return '';
  }
}
