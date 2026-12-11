/**
 * Flag-gated runtime bridge for CommsGovernor + comms_ledger (`UNIFIED_COMMS_GOVERNOR`).
 * Flag OFF: zero Firestore I/O, returns `{ action: 'allow', reason: 'ok' }` for flag-off parity.
 *
 * @module services/messaging/comms-governor-runtime
 */
import type { Firestore } from '@google-cloud/firestore';
import { flagOn, type Env } from '../../config/env-flag.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isValidTimeZone } from '../../utils/time-zone.js';
import { evaluateCommsGovernor } from './comms-governor.js';
import type {
  CommsChannel,
  CommsDecision,
  CommsGovernorPrefs,
  CommsLedgerEntry,
  CommsOutcome,
  CommsPriority,
  CommsProactiveFrequency,
  CommsQuietWindow,
} from './comms-governor-types.js';
import { hashCommsKey, readRecentCommsLedger, recordCommsLedgerEntry } from './comms-ledger.js';
import { focusFromDoc } from './focus.js';
import { prefsFromDoc, savedQuietSpan } from './prefs.js';

const log = createLogger({ module: 'comms-governor' });
const USERS_COLLECTION = 'bogle_users';
const LOOKBACK_MS = 14 * 24 * 3_600_000;
const DEFAULT_QUIET: CommsQuietWindow = { startHour: 21, startMinute: 0, endHour: 8, endMinute: 0 };

type RawDoc = Record<string, unknown>;

function asRecord(value: unknown): RawDoc | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as RawDoc)
    : undefined;
}

function parseWindow(startVal: unknown, endVal: unknown): CommsQuietWindow | null {
  const clock = (v: unknown): { h: number; m: number } | null => {
    if (typeof v !== 'string') return null;
    const match = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
    if (!match) return null;
    const [h, m] = [Number(match[1]), Number(match[2])];
    return h >= 0 && h <= 23 && m >= 0 && m <= 59 ? { h, m } : null;
  };
  const [s, e] = [clock(startVal), clock(endVal)];
  return s && e ? { startHour: s.h, startMinute: s.m, endHour: e.h, endMinute: e.m } : null;
}

function parseDate(value: unknown): Date | undefined {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return new Date(ms);
  }
  const obj = asRecord(value);
  if (obj && typeof obj.toDate === 'function') {
    const d = (obj.toDate as () => unknown)();
    if (d instanceof Date && Number.isFinite(d.getTime())) return d;
  }
  return undefined;
}

function resolveUserTimeZone(user: RawDoc): string | undefined {
  const outreach = asRecord(user.outreachPreferences);
  const candidates = [
    asRecord(user.messagingPrefs)?.zone,
    user.timezone,
    user.timeZone,
    asRecord(user.preferences)?.timezone,
    asRecord(outreach?.quietHours)?.timezone,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && isValidTimeZone(c.trim())) return c.trim();
  }
  return undefined;
}

function resolveFrequency(user: RawDoc): CommsProactiveFrequency | undefined {
  const outreach = asRecord(user.outreachPreferences);
  const raw = user.proactiveFrequency ?? outreach?.proactiveFrequency;
  if (raw === 'off' || raw === 'light' || raw === 'gentle' || raw === 'normal') return raw;
  return outreach?.enabled === false ? 'off' : undefined;
}

function collectQuietWindows(user: RawDoc, env?: Env): CommsQuietWindow[] {
  const windows: CommsQuietWindow[] = [];
  if (flagOn('QUIET_HOURS_UNIFIED', env)) {
    const quiet = asRecord(asRecord(user.outreachPreferences)?.quietHours);
    if (quiet?.enabled !== false) {
      windows.push(parseWindow(quiet?.start, quiet?.end) ?? DEFAULT_QUIET);
    }
  } else {
    windows.push(DEFAULT_QUIET);
  }
  if (flagOn('QUIET_HOURS_FROM_PREFS', env)) {
    const saved = savedQuietSpan(user);
    const win = saved ? parseWindow(saved.start, saved.end) : null;
    if (win) windows.push(win);
  }
  return windows;
}

function extractGovernorPrefs(user: RawDoc, env?: Env): CommsGovernorPrefs {
  const outreach = asRecord(user.outreachPreferences);
  const messaging = prefsFromDoc(user);
  const maxPerDay =
    typeof messaging.maxPerDay === 'number'
      ? messaging.maxPerDay
      : typeof outreach?.maxPerDay === 'number'
        ? outreach.maxPerDay
        : undefined;
  const maxPerWeek = typeof outreach?.maxPerWeek === 'number' ? outreach.maxPerWeek : undefined;
  const snoozeUntil = parseDate(user.proactiveSnoozeUntil ?? outreach?.proactiveSnoozeUntil);
  const tier = typeof user.tier === 'string' && user.tier.trim() ? user.tier.trim() : undefined;
  return {
    proactiveFrequency: resolveFrequency(user),
    ...(tier ? { tier } : {}),
    ...(maxPerDay !== undefined ? { maxPerDay } : {}),
    ...(maxPerWeek !== undefined ? { maxPerWeek } : {}),
    ...(snoozeUntil ? { snoozeUntil } : {}),
    quietWindows: collectQuietWindows(user, env),
  };
}

function extractLastInteraction(user: RawDoc): Date | undefined {
  const times = [user.lastInteractionAt, user.lastTalkedAt, user.lastSessionEnd]
    .map(parseDate)
    .filter((d): d is Date => d !== undefined)
    .map((d) => d.getTime());
  return times.length > 0 ? new Date(Math.max(...times)) : undefined;
}

async function loadUserDoc(
  userId: string,
  provided: RawDoc | undefined,
  store: Firestore | null
): Promise<RawDoc> {
  if (provided) return provided;
  if (!store) return {};
  const snap = await store.collection(USERS_COLLECTION).doc(userId).get();
  return snap.exists ? (snap.data() ?? {}) : {};
}

interface GovernSendInput {
  readonly userId: string;
  readonly channel: CommsChannel;
  readonly priority: CommsPriority;
  readonly kind?: string;
  readonly topic?: string;
  readonly itemId?: string;
  readonly userDoc?: RawDoc;
  readonly now?: Date;
  readonly env?: Env;
  readonly db?: Firestore;
}

export async function governProactiveSend(input: GovernSendInput): Promise<CommsDecision> {
  if (!flagOn('UNIFIED_COMMS_GOVERNOR', input.env)) {
    return { action: 'allow', reason: 'ok', channel: input.channel };
  }
  const now = input.now ?? new Date();
  const store = input.db ?? getFirestoreDb();
  const safeUser = await loadUserDoc(input.userId, input.userDoc, store);
  const entries = await readRecentCommsLedger(
    input.userId,
    new Date(now.getTime() - LOOKBACK_MS),
    store ?? undefined
  );
  const focus = flagOn('FOCUS_HOLD', input.env)
    ? focusFromDoc(asRecord(safeUser.messagingPrefs)?.focus)
    : undefined;
  const decision = evaluateCommsGovernor(
    {
      channel: input.channel,
      priority: input.priority,
      ...(input.kind ? { kind: input.kind } : {}),
      ...(input.topic ? { topicHash: hashCommsKey(input.topic) } : {}),
      ...(input.itemId ? { itemHash: hashCommsKey(input.itemId) } : {}),
    },
    {
      now,
      timeZone: resolveUserTimeZone(safeUser),
      prefs: extractGovernorPrefs(safeUser, input.env),
      focus,
      entries,
      lastUserInteractionAt: extractLastInteraction(safeUser),
    }
  );
  log.info(
    {
      userId: input.userId,
      channel: input.channel,
      action: decision.action,
      reason: decision.reason,
      ...(input.kind ? { kind: input.kind } : {}),
    },
    'Comms governor decision'
  );
  return decision;
}

interface RecordGovernedSendInput {
  readonly userId: string;
  readonly channel: CommsChannel;
  readonly outcome: CommsOutcome;
  readonly proactive: boolean;
  readonly kind?: string;
  readonly topic?: string;
  readonly itemId?: string;
  readonly personaId?: string;
  readonly now?: Date;
  readonly env?: Env;
  readonly db?: Firestore;
}

export async function recordGovernedSend(
  input: RecordGovernedSendInput
): Promise<CommsLedgerEntry | null> {
  if (!flagOn('UNIFIED_COMMS_GOVERNOR', input.env)) return null;
  const now = input.now ?? new Date();
  return recordCommsLedgerEntry(
    input.userId,
    {
      channel: input.channel,
      sentAt: now.toISOString(),
      outcome: input.outcome,
      proactive: input.proactive,
      ...(input.topic ? { topicHash: hashCommsKey(input.topic) } : {}),
      ...(input.itemId ? { itemHash: hashCommsKey(input.itemId) } : {}),
      ...(input.kind ? { kind: input.kind } : {}),
      ...(input.personaId ? { personaId: input.personaId } : {}),
    },
    input.db
  );
}
