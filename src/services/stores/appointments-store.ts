/**
 * Durable Firestore Appointments Store.
 *
 * Replaces the volatile in-memory Map in appointment-core.ts when
 * DURABLE_WORKFLOW_ENGINE is enabled. Persists user appointments in the
 * top-level `scheduled_appointments` collection (keyed by `userId`),
 * registered in user-stores.ts for GDPR erasure and user-records-export.ts
 * for data portability.
 *
 * @module services/stores/appointments-store
 */

import type { Firestore } from '@google-cloud/firestore';
import { safeSet } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'appointments-store' });

const SCHEDULED_APPOINTMENTS_COLLECTION = 'scheduled_appointments';

export interface DurableAppointmentRecord {
  readonly id: string;
  readonly userId: string;
  readonly type: string;
  readonly businessName: string;
  readonly businessPhone?: string;
  readonly address?: string;
  readonly requestedDateTime: string;
  readonly confirmedDateTime?: string;
  readonly duration?: number;
  readonly partySize?: number;
  readonly forPerson?: string;
  readonly specialRequests?: string;
  readonly status: string;
  readonly callAttempts: number;
  readonly lastCallAt?: string;
  readonly confirmationNumber?: string;
  readonly notes: readonly string[];
  readonly linkedMilestoneId?: string;
  readonly linkedEventName?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function parseAppointment(raw: unknown): DurableAppointmentRecord | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== 'string' ||
    typeof raw.userId !== 'string' ||
    typeof raw.type !== 'string' ||
    typeof raw.businessName !== 'string' ||
    typeof raw.requestedDateTime !== 'string' ||
    typeof raw.status !== 'string'
  ) {
    return null;
  }
  return {
    id: raw.id,
    userId: raw.userId,
    type: raw.type,
    businessName: raw.businessName,
    ...(typeof raw.businessPhone === 'string' ? { businessPhone: raw.businessPhone } : {}),
    ...(typeof raw.address === 'string' ? { address: raw.address } : {}),
    requestedDateTime: raw.requestedDateTime,
    ...(typeof raw.confirmedDateTime === 'string'
      ? { confirmedDateTime: raw.confirmedDateTime }
      : {}),
    ...(typeof raw.duration === 'number' ? { duration: raw.duration } : {}),
    ...(typeof raw.partySize === 'number' ? { partySize: raw.partySize } : {}),
    ...(typeof raw.forPerson === 'string' ? { forPerson: raw.forPerson } : {}),
    ...(typeof raw.specialRequests === 'string' ? { specialRequests: raw.specialRequests } : {}),
    status: raw.status,
    callAttempts: typeof raw.callAttempts === 'number' ? raw.callAttempts : 0,
    ...(typeof raw.lastCallAt === 'string' ? { lastCallAt: raw.lastCallAt } : {}),
    ...(typeof raw.confirmationNumber === 'string'
      ? { confirmationNumber: raw.confirmationNumber }
      : {}),
    notes: Array.isArray(raw.notes)
      ? raw.notes.filter((n): n is string => typeof n === 'string')
      : [],
    ...(typeof raw.linkedMilestoneId === 'string'
      ? { linkedMilestoneId: raw.linkedMilestoneId }
      : {}),
    ...(typeof raw.linkedEventName === 'string' ? { linkedEventName: raw.linkedEventName } : {}),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : raw.requestedDateTime,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : raw.requestedDateTime,
  };
}

export class DurableAppointmentsStore {
  private readonly cache = new Map<string, DurableAppointmentRecord>();

  constructor(private readonly db: Firestore | null) {}

  get hasDb(): boolean {
    return this.db !== null;
  }

  async save(record: DurableAppointmentRecord): Promise<void> {
    this.cache.set(record.id, record);
    if (!this.db) return;
    const ref = this.db.collection(SCHEDULED_APPOINTMENTS_COLLECTION).doc(record.id);
    await safeSet(ref, record);
    log.debug({ appointmentId: record.id, status: record.status }, 'Persisted durable appointment');
  }

  getCached(id: string): DurableAppointmentRecord | undefined {
    return this.cache.get(id);
  }

  listCachedForUser(userId: string): DurableAppointmentRecord[] {
    return [...this.cache.values()].filter((r) => r.userId === userId);
  }

  async getById(id: string): Promise<DurableAppointmentRecord | null> {
    const cached = this.cache.get(id);
    if (cached) return cached;
    if (!this.db) return null;
    const snap = await this.db.collection(SCHEDULED_APPOINTMENTS_COLLECTION).doc(id).get();
    if (!snap.exists) return null;
    const parsed = parseAppointment(snap.data());
    if (parsed) this.cache.set(parsed.id, parsed);
    return parsed;
  }

  async listForUser(userId: string): Promise<DurableAppointmentRecord[]> {
    if (!this.db) return this.listCachedForUser(userId);
    const snap = await this.db
      .collection(SCHEDULED_APPOINTMENTS_COLLECTION)
      .where('userId', '==', userId)
      .get();
    const records = snap.docs
      .map((d) => parseAppointment(d.data()))
      .filter((r): r is DurableAppointmentRecord => r !== null);
    for (const r of records) this.cache.set(r.id, r);
    return records;
  }

  clearUserCache(userId: string): void {
    for (const [id, rec] of this.cache) {
      if (rec.userId === userId) this.cache.delete(id);
    }
  }
}

let defaultAppointmentsStore: DurableAppointmentsStore | null = null;

export function getDurableAppointmentsStore(db?: Firestore | null): DurableAppointmentsStore {
  if (db !== undefined) {
    defaultAppointmentsStore = new DurableAppointmentsStore(db);
    return defaultAppointmentsStore;
  }
  if (!defaultAppointmentsStore) {
    defaultAppointmentsStore = new DurableAppointmentsStore(null);
  }
  return defaultAppointmentsStore;
}

export function clearDurableAppointmentsCache(userId: string): void {
  defaultAppointmentsStore?.clearUserCache(userId);
}
