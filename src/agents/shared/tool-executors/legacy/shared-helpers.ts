/**
 * Shared types and helpers for decomposed legacy fallback tool handlers.
 *
 * @module agents/shared/tool-executors/legacy/shared-helpers
 */

import type { CollectionReference, Firestore } from 'firebase-admin/firestore';

export type LegacyDispatchResult = { handled: true; result: unknown } | null;

export function handled(result: unknown): LegacyDispatchResult {
  return { handled: true, result };
}

export type FactsCollectionGetter = (db: Firestore, userId: string) => CollectionReference;

export type DirectSendHoldCheck = (phone: string, userId: string) => Promise<string | null>;
