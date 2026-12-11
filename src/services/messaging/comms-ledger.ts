/**
 * Firestore-backed zero-PII cross-channel ledger (`bogle_users/{uid}/comms_ledger/{id}`).
 * Persists only opaque SHA-256 topic/item hashes, channel, timestamps, outcome, and tags.
 *
 * @module services/messaging/comms-ledger
 */
import { createHash, randomUUID } from 'node:crypto';
import { Timestamp, type Firestore } from '@google-cloud/firestore';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { safeSet } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { CommsChannel, CommsLedgerEntry, CommsOutcome } from './comms-governor-types.js';

const log = createLogger({ module: 'comms-ledger' });
const USERS_COLLECTION = 'bogle_users';
const COMMS_LEDGER_SUBCOLLECTION = 'comms_ledger';
const DEFAULT_TTL_DAYS = 30;
const DAY_MS = 24 * 3_600_000;
const MAX_READ_ENTRIES = 100;

const VALID_CHANNELS: ReadonlySet<string> = new Set(['sms', 'push', 'email', 'in_app', 'call']);
const VALID_OUTCOMES: ReadonlySet<string> = new Set([
  'sent',
  'delivered',
  'replied',
  'ignored',
  'dismissed',
  'failed',
]);

const isChannel = (v: unknown): v is CommsChannel => typeof v === 'string' && VALID_CHANNELS.has(v);
const isOutcome = (v: unknown): v is CommsOutcome => typeof v === 'string' && VALID_OUTCOMES.has(v);

/** Deterministic, opaque, non-reversible SHA-256 hash prefix for topic/item identifiers. */
export function hashCommsKey(raw: string): string {
  return createHash('sha256').update(raw.trim().toLowerCase()).digest('hex').slice(0, 24);
}

interface RecordCommsLedgerInput {
  readonly id?: string;
  readonly channel: CommsChannel;
  readonly sentAt: string;
  readonly outcome: CommsOutcome;
  readonly proactive: boolean;
  readonly topicHash?: string;
  readonly itemHash?: string;
  readonly kind?: string;
  readonly personaId?: string;
  readonly respondedAt?: string;
  readonly ttlDays?: number;
}

function toStoredDoc(input: RecordCommsLedgerInput, expireAt: Timestamp): Record<string, unknown> {
  return {
    channel: input.channel,
    sentAt: input.sentAt,
    outcome: input.outcome,
    proactive: input.proactive,
    expireAt,
    ...(input.topicHash ? { topicHash: input.topicHash } : {}),
    ...(input.itemHash ? { itemHash: input.itemHash } : {}),
    ...(input.kind ? { kind: input.kind } : {}),
    ...(input.personaId ? { personaId: input.personaId } : {}),
    ...(input.respondedAt ? { respondedAt: input.respondedAt } : {}),
  };
}

function fromStoredDoc(id: string, data: Record<string, unknown>): CommsLedgerEntry | null {
  if (!isChannel(data.channel) || !isOutcome(data.outcome)) return null;
  if (typeof data.sentAt !== 'string' || typeof data.proactive !== 'boolean') return null;
  return {
    id,
    channel: data.channel,
    sentAt: data.sentAt,
    outcome: data.outcome,
    proactive: data.proactive,
    ...(typeof data.topicHash === 'string' ? { topicHash: data.topicHash } : {}),
    ...(typeof data.itemHash === 'string' ? { itemHash: data.itemHash } : {}),
    ...(typeof data.kind === 'string' ? { kind: data.kind } : {}),
    ...(typeof data.personaId === 'string' ? { personaId: data.personaId } : {}),
    ...(typeof data.respondedAt === 'string' ? { respondedAt: data.respondedAt } : {}),
  };
}

export async function readRecentCommsLedger(
  userId: string,
  since: Date,
  db?: Firestore
): Promise<CommsLedgerEntry[]> {
  const store = db ?? getFirestoreDb();
  if (!store) return [];
  const snap = await store
    .collection(USERS_COLLECTION)
    .doc(userId)
    .collection(COMMS_LEDGER_SUBCOLLECTION)
    .where('sentAt', '>=', since.toISOString())
    .orderBy('sentAt', 'desc')
    .limit(MAX_READ_ENTRIES)
    .get();
  const entries: CommsLedgerEntry[] = [];
  for (const doc of snap.docs) {
    const parsed = fromStoredDoc(doc.id, doc.data());
    if (parsed) entries.push(parsed);
  }
  return entries;
}

export async function recordCommsLedgerEntry(
  userId: string,
  input: RecordCommsLedgerInput,
  db?: Firestore
): Promise<CommsLedgerEntry | null> {
  const store = db ?? getFirestoreDb();
  if (!store) return null;
  const id = input.id ?? randomUUID();
  const sentMs = Date.parse(input.sentAt);
  const baseMs = Number.isFinite(sentMs) ? sentMs : Date.now();
  const ttlDays =
    typeof input.ttlDays === 'number' && input.ttlDays > 0 ? input.ttlDays : DEFAULT_TTL_DAYS;
  // Stored as a Firestore Timestamp ready for a prod TTL policy (enabled in prod first per indexes-file.test.ts).
  const expireAt = Timestamp.fromMillis(baseMs + ttlDays * DAY_MS);
  const ref = store
    .collection(USERS_COLLECTION)
    .doc(userId)
    .collection(COMMS_LEDGER_SUBCOLLECTION)
    .doc(id);
  await safeSet(ref, toStoredDoc(input, expireAt));
  log.debug(
    {
      userId,
      entryId: id,
      channel: input.channel,
      outcome: input.outcome,
      proactive: input.proactive,
    },
    'Comms ledger entry recorded'
  );
  return {
    id,
    channel: input.channel,
    sentAt: input.sentAt,
    outcome: input.outcome,
    proactive: input.proactive,
    ...(input.topicHash ? { topicHash: input.topicHash } : {}),
    ...(input.itemHash ? { itemHash: input.itemHash } : {}),
    ...(input.kind ? { kind: input.kind } : {}),
    ...(input.personaId ? { personaId: input.personaId } : {}),
    ...(input.respondedAt ? { respondedAt: input.respondedAt } : {}),
  };
}
