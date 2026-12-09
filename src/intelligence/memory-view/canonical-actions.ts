/**
 * Canonical MEMORY_VIEW user-control action dispatcher (confirm, correct via
 * AGM revision, retract, hard_forget via PR 1.2 forget-cascade + persisted
 * forgetGeneration bump).
 *
 * Pure domain module: zero Firestore imports, zero load-time cycles.
 *
 * @module intelligence/memory-view/canonical-actions
 */

import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'CanonicalMemoryActions' });

export type CanonicalAction = 'confirm' | 'correct' | 'retract' | 'hard_forget';

export type CanonicalActionResult =
  | { kind: 'done'; replacedBy?: string; forgetGeneration?: number }
  | { kind: 'not-found' }
  | { kind: 'invalid'; reason: string }
  | { kind: 'not-kept'; reason: 'credential' };

export interface CanonicalActionStore {
  confirmClaim: (userId: string, id: string, at: string) => Promise<boolean>;
  correctClaim: (
    userId: string,
    id: string,
    value: string,
    at: string
  ) => Promise<CanonicalActionResult>;
  retractClaim: (userId: string, id: string, at: string) => Promise<boolean>;
  hardForgetClaim: (
    userId: string,
    id: string,
    at: string
  ) => Promise<{ found: boolean; forgetGeneration?: number }>;
  confirmPrediction?: (userId: string, id: string, at: string) => Promise<boolean>;
  retractPrediction?: (userId: string, id: string, at: string) => Promise<boolean>;
  hardForgetPrediction?: (
    userId: string,
    id: string,
    at: string
  ) => Promise<{ found: boolean; forgetGeneration?: number }>;
}

const MAX_CORRECTION_CHARS = 200;

function cleanValue(value: unknown): string | { reason: string } {
  if (typeof value !== 'string') return { reason: 'value must be text' };
  const clean = value
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return { reason: 'value is empty' };
  if (clean.length > MAX_CORRECTION_CHARS) {
    return { reason: `value is over ${MAX_CORRECTION_CHARS} characters` };
  }
  return clean;
}

/** Apply one canonical user-control action (confirm, correct, retract, hard_forget). */
export async function applyCanonicalAction(
  userId: string,
  item: { kind: 'claim' | 'prediction'; id: string },
  request: { action: CanonicalAction; value?: unknown },
  { store, now = new Date() }: { store: CanonicalActionStore; now?: Date }
): Promise<CanonicalActionResult> {
  const at = now.toISOString();
  const { kind, id } = item;
  const { action } = request;

  if (kind === 'prediction') {
    if (action === 'correct') {
      return { kind: 'invalid', reason: 'predictions can be confirmed, retracted, or forgotten' };
    }
    if (action === 'confirm') {
      const ok = (await store.confirmPrediction?.(userId, id, at)) ?? false;
      log.info({ kind, action, found: ok }, 'Applied canonical memory view action');
      return ok ? { kind: 'done' } : { kind: 'not-found' };
    }
    if (action === 'retract') {
      const ok = (await store.retractPrediction?.(userId, id, at)) ?? false;
      log.info({ kind, action, found: ok }, 'Applied canonical memory view action');
      return ok ? { kind: 'done' } : { kind: 'not-found' };
    }
    const res = (await store.hardForgetPrediction?.(userId, id, at)) ?? { found: false };
    log.info({ kind, action, found: res.found }, 'Applied canonical memory view action');
    return res.found
      ? {
          kind: 'done',
          ...(res.forgetGeneration !== undefined && { forgetGeneration: res.forgetGeneration }),
        }
      : { kind: 'not-found' };
  }

  if (action === 'confirm') {
    const ok = await store.confirmClaim(userId, id, at);
    log.info({ kind, action, found: ok }, 'Applied canonical memory view action');
    return ok ? { kind: 'done' } : { kind: 'not-found' };
  }
  if (action === 'correct') {
    const clean = cleanValue(request.value);
    if (typeof clean !== 'string') return { kind: 'invalid', reason: clean.reason };
    const result = await store.correctClaim(userId, id, clean, at);
    log.info({ kind, action, outcome: result.kind }, 'Applied canonical memory view action');
    return result;
  }
  if (action === 'retract') {
    const ok = await store.retractClaim(userId, id, at);
    log.info({ kind, action, found: ok }, 'Applied canonical memory view action');
    return ok ? { kind: 'done' } : { kind: 'not-found' };
  }
  const res = await store.hardForgetClaim(userId, id, at);
  log.info(
    { kind, action, found: res.found, hasGeneration: res.forgetGeneration !== undefined },
    'Applied canonical memory view action'
  );
  return res.found
    ? {
        kind: 'done',
        ...(res.forgetGeneration !== undefined && { forgetGeneration: res.forgetGeneration }),
      }
    : { kind: 'not-found' };
}
