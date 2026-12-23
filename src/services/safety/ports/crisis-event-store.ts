/**
 * Port types for crisis event persistence (L3:judgment).
 *
 * Pure domain/port contract with zero I/O or vendor SDK imports.
 * Implemented by L1 adapters in `src/services/safety/adapters/`.
 *
 * @module services/safety/ports/crisis-event-store
 */

import type { CrisisSeverity, CrisisType } from '../crisis-detection.js';

/** Which reader made the gate's replace decision (crisis-gate.ts). */
export type CrisisReader = 'pattern' | 'classifier';

/**
 * One crisis_events document (CRISIS_EVENT_RECORD, agents/safety/crisis-event-record.ts):
 * ids, fixed enums and a time, never the caller's words. Kept permanently: it carries no
 * expiry field, so no TTL policy can delete it (Seth, 2026-11-13). Erased and exported with
 * the account (user-stores.ts, user-records-export.ts).
 */
export interface StoredCrisisEvent {
  userId: string;
  sessionId?: string;
  personaId?: string;
  crisisType: CrisisType;
  severity: CrisisSeverity;
  reader: CrisisReader;
  /** The script spoken names 988 or 911 */
  resourcesProvided: boolean;
  createdAt: Date;
}
