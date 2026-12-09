/**
 * Canonical Firestore store for the Activity ledger (#2959):
 *   - `bogle_users/{uid}/activity/{activityId}` (strictly parsed via `toActivity`)
 *   - `bogle_users/{uid}/activity/{activityId}/events/{seq}` (append-only change log, zero words)
 *
 * Enforces member identity, account erasure checks, optimistic transactional revisions,
 * idempotency keys (`appliedKeys`), and zero-PII structured logging.
 *
 * @module services/activity/activity-store
 */

import { randomUUID } from 'node:crypto';
import type {
  CollectionReference,
  DocumentReference,
  Firestore,
  Query,
} from '@google-cloud/firestore';
import { isErasedOrErasing } from '../../utils/erasing-mark.js';
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isMemberIdentity } from '../identity/member-identity.js';
import type {
  Activity,
  ActivityChange,
  ActivityEvent,
  ActivityState,
} from './activity.js';
import { applyChange, type Refusal } from './activity-change.js';
import { toActivity } from './activity-parse.js';

const log = createLogger({ module: 'activity-store' });

const UID_RE = /^[\w:.@+-]{1,200}$/;
const DOC_ID_RE = /^[\w:.@+-]{1,200}$/;
const DEFAULT_LIMIT = 100;
const CLOSED_STATES: ReadonlySet<ActivityState> = new Set(['done', 'failed', 'cancelled']);

export interface ListActivityOptions {
  readonly kind?: Activity['kind'];
  readonly state?: ActivityState;
  readonly subjectKey?: string;
  readonly openOnly?: boolean;
  readonly limit?: number;
}

export type ActivityStoreRefusal = Refusal | 'not_member' | 'erased';

export type ActivityApplyResult =
  | {
      readonly ok: true;
      readonly op: 'created' | 'updated' | 'noop';
      readonly activity: Activity;
      readonly event: ActivityEvent | null;
    }
  | {
      readonly ok: false;
      readonly reason: ActivityStoreRefusal;
    };

/** Pure storage port for the canonical Activity ledger (#2959). */
export interface ActivityStore {
  readonly getById: (userId: string, activityId: string) => Promise<Activity | null>;
  readonly listByUser: (userId: string, opts?: ListActivityOptions) => Promise<Activity[]>;
  readonly listEvents: (
    userId: string,
    activityId: string,
    limit?: number
  ) => Promise<ActivityEvent[]>;
  readonly apply: (userId: string, change: ActivityChange) => Promise<ActivityApplyResult>;
}

function assertValidUserId(uid: string): void {
  if (!UID_RE.test(uid) || uid.includes('..')) {
    throw new Error('activity-store: refusing an invalid user id');
  }
}

function assertValidActivityId(id: string): void {
  if (!DOC_ID_RE.test(id) || id.includes('..')) {
    throw new Error('activity-store: refusing an invalid activity id');
  }
}

export function activityCollection(db: Firestore, uid: string): CollectionReference {
  assertValidUserId(uid);
  return db.collection('bogle_users').doc(uid).collection('activity');
}

export function activityDoc(db: Firestore, uid: string, id: string): DocumentReference {
  assertValidActivityId(id);
  return activityCollection(db, uid).doc(id);
}

export function activityEventsCollection(
  db: Firestore,
  uid: string,
  id: string
): CollectionReference {
  return activityDoc(db, uid, id).collection('events');
}

function parseDoc(uid: string, doc: { id: string; data: () => unknown }): Activity | null {
  const parsed = toActivity(doc.id, doc.data());
  if (!parsed) {
    log.warn({ uid, activityId: doc.id, reason: 'invalid_schema' }, 'Quarantined invalid activity');
  }
  return parsed;
}

function toStoredActivity(activity: Activity): Record<string, unknown> {
  const { id: _id, ...rest } = activity;
  return cleanForFirestore(rest) as Record<string, unknown>;
}

function formatEventDocId(seq: number): string {
  return String(seq).padStart(6, '0');
}

function parseEventDoc(raw: unknown): ActivityEvent | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.activityId !== 'string' ||
    typeof o.seq !== 'number' ||
    !Number.isSafeInteger(o.seq) ||
    o.seq < 1 ||
    typeof o.at !== 'string' ||
    (o.op !== 'create' && o.op !== 'update') ||
    typeof o.to !== 'string' ||
    !Array.isArray(o.fields) ||
    typeof o.source !== 'string'
  ) {
    return null;
  }
  return raw as ActivityEvent;
}

function toStoredEvent(event: ActivityEvent): Record<string, unknown> {
  return {
    activityId: event.activityId,
    seq: event.seq,
    at: event.at,
    op: event.op,
    from: event.from,
    to: event.to,
    fields: [...event.fields],
    source: event.source,
    ...(event.reason ? { reason: event.reason } : {}),
    ...(event.key ? { key: event.key } : {}),
  };
}

/** Creates a Firestore-backed canonical `ActivityStore` over `db`. */
export function firestoreActivityStore(db: Firestore): ActivityStore {
  return {
    async getById(userId, activityId) {
      if (!isMemberIdentity(userId)) return null;
      assertValidUserId(userId);
      assertValidActivityId(activityId);
      const snap = await activityDoc(db, userId, activityId).get();
      if (!snap.exists) return null;
      return parseDoc(userId, snap);
    },

    async listByUser(userId, opts: ListActivityOptions = {}) {
      if (!isMemberIdentity(userId)) return [];
      assertValidUserId(userId);
      let q = activityCollection(db, userId) as Query;
      if (opts.kind) q = q.where('kind', '==', opts.kind);
      if (opts.state) q = q.where('state', '==', opts.state);
      const limit =
        opts.limit !== undefined && opts.limit > 0
          ? Math.min(opts.limit, DEFAULT_LIMIT)
          : DEFAULT_LIMIT;
      const snap = await q.limit(limit).get();
      const records: Activity[] = [];
      for (const doc of snap.docs) {
        const parsed = parseDoc(userId, doc);
        if (!parsed) continue;
        if (opts.openOnly && CLOSED_STATES.has(parsed.state)) continue;
        if (opts.subjectKey && !parsed.subjectKeys.includes(opts.subjectKey)) continue;
        records.push(parsed);
      }
      return records;
    },

    async listEvents(userId, activityId, limit = DEFAULT_LIMIT) {
      if (!isMemberIdentity(userId)) return [];
      assertValidUserId(userId);
      assertValidActivityId(activityId);
      const cap = Math.max(1, Math.min(limit, DEFAULT_LIMIT));
      const snap = await activityEventsCollection(db, userId, activityId).limit(cap).get();
      const events: ActivityEvent[] = [];
      for (const doc of snap.docs) {
        const parsed = parseEventDoc(doc.data());
        if (parsed) events.push(parsed);
      }
      return events.sort((a, b) => a.seq - b.seq);
    },

    async apply(userId, change) {
      if (!isMemberIdentity(userId) || !UID_RE.test(userId) || userId.includes('..')) {
        return { ok: false, reason: 'not_member' };
      }
      const targetId =
        change.op === 'create' ? (change.id ?? `act_${randomUUID().slice(0, 16)}`) : change.id;
      if (!DOC_ID_RE.test(targetId) || targetId.includes('..')) {
        return { ok: false, reason: 'invalid' };
      }
      const nowIso = (change.at ?? new Date()).toISOString();

      return db.runTransaction(async (tx): Promise<ActivityApplyResult> => {
        const userSnap = await tx.get(db.collection('bogle_users').doc(userId));
        if (isErasedOrErasing(userSnap)) return { ok: false, reason: 'erased' };

        const docRef = activityDoc(db, userId, targetId);
        const existingSnap = await tx.get(docRef);
        const current = existingSnap.exists ? parseDoc(userId, existingSnap) : null;
        if (existingSnap.exists && !current) return { ok: false, reason: 'invalid' };

        if (current && change.key && current.appliedKeys.includes(change.key)) {
          log.debug(
            { uid: userId, activityId: targetId, op: 'noop', revision: current.revision },
            'Activity change skipped by idempotency key'
          );
          return { ok: true, op: 'noop', activity: current, event: null };
        }

        const result = applyChange(current, change, targetId, nowIso);
        if (typeof result === 'string') {
          log.warn(
            { uid: userId, activityId: targetId, op: change.op, reason: result },
            'Refused activity ledger change'
          );
          return { ok: false, reason: result };
        }

        const eventRef = activityEventsCollection(db, userId, targetId).doc(
          formatEventDocId(result.event.seq)
        );
        tx.set(docRef, cleanForFirestore(toStoredActivity(result.next)));
        tx.set(eventRef, cleanForFirestore(toStoredEvent(result.event)));

        log.info(
          {
            uid: userId,
            activityId: targetId,
            op: change.op,
            state: result.next.state,
            revision: result.next.revision,
          },
          'Activity ledger updated'
        );
        return {
          ok: true,
          op: change.op === 'create' ? 'created' : 'updated',
          activity: result.next,
          event: result.event,
        };
      });
    },
  };
}
