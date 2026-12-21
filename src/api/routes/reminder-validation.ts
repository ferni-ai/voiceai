/**
 * Validation and Firestore mapping helpers for /api/reminders (matching reminder-scheduler schema).
 *
 * @module api/routes/reminder-validation
 */
import { randomBytes } from 'node:crypto';

type ReminderDeliveryMethod = 'sms' | 'email' | 'call' | 'voice_message' | 'in_app';
type ReminderStatus =
  | 'pending'
  | 'sending'
  | 'delivered'
  | 'failed'
  | 'cancelled'
  | 'completed'
  | 'missed'
  | 'in_app_unnotified';

const MAX_MESSAGE_CHARS = 500;
const RESERVED_FIRESTORE_ID = /^__.*__$/;
const VALID_METHODS: ReadonlySet<string> = new Set<ReminderDeliveryMethod>([
  'sms',
  'email',
  'call',
  'voice_message',
  'in_app',
]);
const VALID_STATUSES: ReadonlySet<string> = new Set<ReminderStatus>([
  'pending',
  'sending',
  'delivered',
  'failed',
  'cancelled',
  'completed',
  'missed',
  'in_app_unnotified',
]);
const USER_PATCH_STATUSES: ReadonlySet<string> = new Set<ReminderStatus>([
  'pending',
  'cancelled',
  'completed',
]);

export function isReservedReminderId(id: string): boolean {
  return RESERVED_FIRESTORE_ID.test(id);
}

export interface ReminderRecord {
  id: string;
  userId: string;
  message: string;
  subject?: string;
  context?: string;
  scheduledFor: string;
  timezone: string;
  deliveryMethod: ReminderDeliveryMethod;
  deliveryAddress: string;
  status: ReminderStatus;
  attempts: number;
  createdAt: string;
  createdBy: string;
  personaId?: string;
  contactId?: string;
  contactName?: string;
}

function toIsoString(value: unknown): string {
  const date = (value as { toDate?: () => Date } | null)?.toDate?.() ?? value;
  if (date instanceof Date && !Number.isNaN(date.getTime())) return date.toISOString();
  if (typeof date === 'string' && !Number.isNaN(Date.parse(date))) {
    return new Date(date).toISOString();
  }
  return '';
}

export function toReminderRecord(
  id: string,
  userId: string,
  data: Record<string, unknown>
): ReminderRecord {
  const method =
    typeof data.deliveryMethod === 'string' && VALID_METHODS.has(data.deliveryMethod)
      ? (data.deliveryMethod as ReminderDeliveryMethod)
      : 'in_app';
  const status =
    typeof data.status === 'string' && VALID_STATUSES.has(data.status)
      ? (data.status as ReminderStatus)
      : 'pending';
  return {
    id,
    userId: typeof data.userId === 'string' ? data.userId : userId,
    message: typeof data.message === 'string' ? data.message : '',
    ...(typeof data.subject === 'string' && { subject: data.subject }),
    ...(typeof data.context === 'string' && { context: data.context }),
    scheduledFor: toIsoString(data.scheduledFor),
    timezone: typeof data.timezone === 'string' && data.timezone ? data.timezone : 'Etc/UTC',
    deliveryMethod: method,
    deliveryAddress: typeof data.deliveryAddress === 'string' ? data.deliveryAddress : '',
    status,
    attempts: typeof data.attempts === 'number' ? data.attempts : 0,
    createdAt: toIsoString(data.createdAt),
    createdBy: typeof data.createdBy === 'string' && data.createdBy ? data.createdBy : 'web',
    ...(typeof data.personaId === 'string' && { personaId: data.personaId }),
    ...(typeof data.contactId === 'string' && { contactId: data.contactId }),
    ...(typeof data.contactName === 'string' && { contactName: data.contactName }),
  };
}

export function parseCreateReminderInput(
  userId: string,
  body: Record<string, unknown>
): { ok: true; reminder: ReminderRecord } | { ok: false; error: string } {
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message || message.length > MAX_MESSAGE_CHARS) {
    return { ok: false, error: 'message is required (1-500 characters)' };
  }
  const scheduledRaw = typeof body.scheduledFor === 'string' ? body.scheduledFor.trim() : '';
  if (!scheduledRaw || Number.isNaN(Date.parse(scheduledRaw))) {
    return { ok: false, error: 'scheduledFor must be a valid ISO timestamp' };
  }
  if (body.deliveryMethod !== undefined && body.deliveryMethod !== 'in_app') {
    return { ok: false, error: "Web reminders only support deliveryMethod 'in_app'" };
  }
  if (body.deliveryAddress !== undefined && body.deliveryAddress !== '') {
    return { ok: false, error: 'deliveryAddress is not allowed for web reminders' };
  }
  const timezone =
    typeof body.timezone === 'string' && body.timezone.trim() ? body.timezone.trim() : 'Etc/UTC';
  const nowIso = new Date().toISOString();
  const id = `reminder_${Date.now()}_${randomBytes(5).toString('hex')}`;
  const optStr = (k: string): string | undefined =>
    typeof body[k] === 'string' && (body[k] as string).trim()
      ? (body[k] as string).trim()
      : undefined;
  return {
    ok: true,
    reminder: {
      id,
      userId,
      message,
      ...(optStr('subject') && { subject: optStr('subject') }),
      ...(optStr('context') && { context: optStr('context') }),
      scheduledFor: new Date(scheduledRaw).toISOString(),
      timezone,
      deliveryMethod: 'in_app',
      deliveryAddress: '',
      status: 'pending',
      attempts: 0,
      createdAt: nowIso,
      createdBy: 'web',
      ...(optStr('personaId') && { personaId: optStr('personaId') }),
      ...(optStr('contactId') && { contactId: optStr('contactId') }),
      ...(optStr('contactName') && { contactName: optStr('contactName') }),
    },
  };
}

export function parsePatchReminderInput(
  body: Record<string, unknown>
): { ok: true; patch: Record<string, unknown> } | { ok: false; error: string } {
  const patch: Record<string, unknown> = {};
  if (body.message !== undefined) {
    const msg = typeof body.message === 'string' ? body.message.trim() : '';
    if (!msg || msg.length > MAX_MESSAGE_CHARS) {
      return { ok: false, error: 'message must be 1-500 characters' };
    }
    patch.message = msg;
  }
  if (body.scheduledFor !== undefined) {
    if (typeof body.scheduledFor !== 'string' || Number.isNaN(Date.parse(body.scheduledFor))) {
      return { ok: false, error: 'scheduledFor must be a valid ISO timestamp' };
    }
    patch.scheduledFor = new Date(body.scheduledFor).toISOString();
  }
  if (body.timezone !== undefined) {
    if (typeof body.timezone !== 'string' || !body.timezone.trim()) {
      return { ok: false, error: 'timezone must be a non-empty string' };
    }
    patch.timezone = body.timezone.trim();
  }
  if (body.deliveryMethod !== undefined) {
    if (body.deliveryMethod !== 'in_app') {
      return { ok: false, error: "Web reminders only support deliveryMethod 'in_app'" };
    }
    patch.deliveryMethod = 'in_app';
  }
  if (body.deliveryAddress !== undefined) {
    return { ok: false, error: 'deliveryAddress cannot be modified via web reminders' };
  }
  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !USER_PATCH_STATUSES.has(body.status)) {
      return { ok: false, error: 'Invalid status: expected pending, cancelled, or completed' };
    }
    patch.status = body.status;
  }
  if (typeof body.subject === 'string') patch.subject = body.subject.trim();
  if (typeof body.context === 'string') patch.context = body.context.trim();
  if (Object.keys(patch).length === 0) {
    return { ok: false, error: 'No valid update fields provided' };
  }
  return { ok: true, patch };
}

/** Patch fields that change what is delivered or when (a re-arm when combined with pending). */
const CONTENT_PATCH_FIELDS = [
  'message',
  'subject',
  'context',
  'scheduledFor',
  'timezone',
  'deliveryMethod',
] as const;

/**
 * Checks a parsed web PATCH against the STORED reminder, which the body alone cannot see.
 * Missing deliveryMethod/status default the same way reminder-scheduler's reminderFromDoc does.
 * - Only in-app reminders are editable here. A pending reminder of any method may be cancelled.
 * - Once the delivery job has taken a reminder (status no longer pending), it cannot be
 *   re-armed (status pending) or have its content or time changed.
 */
export function checkPatchAgainstStored(
  stored: Record<string, unknown>,
  patch: Record<string, unknown>
): { ok: true } | { ok: false; status: 403 | 409; error: string } {
  const method =
    typeof stored.deliveryMethod === 'string' && stored.deliveryMethod
      ? stored.deliveryMethod
      : 'in_app';
  const status = typeof stored.status === 'string' && stored.status ? stored.status : 'pending';
  const patchKeys = Object.keys(patch);
  const cancelOnly = patchKeys.length === 1 && patch.status === 'cancelled';
  if (method !== 'in_app' && !(cancelOnly && status === 'pending')) {
    return { ok: false, status: 403, error: 'Only in-app reminders can be edited here' };
  }
  const rearmsOrEdits = patch.status === 'pending' || CONTENT_PATCH_FIELDS.some((f) => f in patch);
  if (status !== 'pending' && rearmsOrEdits) {
    return {
      ok: false,
      status: 409,
      error: 'This reminder has already been picked up for delivery and can no longer be changed',
    };
  }
  return { ok: true };
}
