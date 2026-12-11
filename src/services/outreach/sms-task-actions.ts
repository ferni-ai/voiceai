/**
 * Deterministic SMS quick-dismiss handler (Channel Comms Wave 0 PR C0.2).
 *
 * Runs strictly after SMS crisis screening and STOP/HELP keywords, and before
 * `smsMemberReply` — works even when `SMS_REPLY` is off, gated behind
 * `SMS_QUICK_DISMISS_ACTIONS` (default off). Zero PII in logs.
 *
 * @module services/outreach/sms-task-actions
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { CheckinItemRef, StoredCheckin } from './checkin-replies.js';
import {
  formatDisambiguator,
  formatQuickDismissReply,
  parseQuickDismissReply,
  type ParsedSmsCommand,
} from './sms-task-action-parser.js';
import {
  firestoreQuickDismissStore,
  type QuickDismissAction,
  type QuickDismissStore,
} from './sms-task-actions-store.js';

const log = createLogger({ module: 'sms-task-actions' });
const WINDOW_MS = 24 * 60 * 60 * 1000;
const ELIGIBLE_KINDS: ReadonlySet<string> = new Set(['morning-brief', 'follow-up', 'reminder']);

interface QuickDismissDeps {
  readonly store?: QuickDismissStore;
  readonly now?: () => Date;
  readonly env?: Env;
}

function refsOfCheckin(c: StoredCheckin): readonly CheckinItemRef[] {
  if (c.itemRefs && c.itemRefs.length > 0) return c.itemRefs;
  if (c.kind === 'follow-up' && c.refId) return [{ store: 'follow_ups', ref: c.refId }];
  if (c.kind === 'reminder' && c.refId) return [{ store: 'reminders', ref: c.refId }];
  return [];
}

function findLatestActionableCheckin(
  records: readonly StoredCheckin[],
  nowMs: number
): { checkin: StoredCheckin; refs: readonly CheckinItemRef[] } | null {
  let best: { checkin: StoredCheckin; refs: readonly CheckinItemRef[]; sentMs: number } | null =
    null;
  for (const r of records) {
    if (r.status !== 'sent' || !r.kind || !ELIGIBLE_KINDS.has(r.kind)) continue;
    const sentMs = Date.parse(r.sentAt);
    if (Number.isNaN(sentMs) || sentMs > nowMs || nowMs - sentMs > WINDOW_MS) continue;
    const refs = refsOfCheckin(r);
    if (refs.length > 0 && (!best || sentMs > best.sentMs)) best = { checkin: r, refs, sentMs };
  }
  return best ? { checkin: best.checkin, refs: best.refs } : null;
}

type ResolvedCommand =
  | {
      readonly kind: 'execute';
      readonly action: QuickDismissAction;
      readonly snoozeMs?: number;
      readonly targets: readonly CheckinItemRef[];
    }
  | { readonly kind: 'prompt'; readonly action: QuickDismissAction; readonly snoozeMs?: number }
  | { readonly kind: 'reply'; readonly message: string }
  | { readonly kind: 'ignore' };

function resolveCommand(
  parsed: Exclude<ParsedSmsCommand, null>,
  checkin: StoredCheckin,
  refs: readonly CheckinItemRef[]
): ResolvedCommand {
  if (parsed.kind === 'index-only') {
    const pending = checkin.pendingQuickAction;
    if (!pending) return { kind: 'ignore' };
    if (parsed.index < 1 || parsed.index > refs.length) {
      return { kind: 'reply', message: formatDisambiguator(refs.length) };
    }
    return {
      kind: 'execute',
      action: pending.action,
      snoozeMs: pending.snoozeMs,
      targets: [refs[parsed.index - 1]],
    };
  }
  const { action, snoozeMs } = parsed;
  if (parsed.all) return { kind: 'execute', action, snoozeMs, targets: refs };
  if (parsed.index !== undefined) {
    if (parsed.index < 1 || parsed.index > refs.length) {
      return refs.length === 1
        ? { kind: 'ignore' }
        : { kind: 'reply', message: formatDisambiguator(refs.length) };
    }
    return { kind: 'execute', action, snoozeMs, targets: [refs[parsed.index - 1]] };
  }
  return refs.length === 1
    ? { kind: 'execute', action, snoozeMs, targets: refs }
    : { kind: 'prompt', action, snoozeMs };
}

export async function handleQuickDismissSms(
  userId: string,
  fromPhone: string,
  body: string,
  deps: QuickDismissDeps = {}
): Promise<string | null> {
  const env = deps.env ?? process.env;
  if (!flagOn('SMS_QUICK_DISMISS_ACTIONS', env)) return null;
  const parsed = parseQuickDismissReply(body);
  if (!parsed) return null;

  const store = deps.store ?? firestoreQuickDismissStore();
  const now = (deps.now ?? (() => new Date()))();
  const match = findLatestActionableCheckin(
    await store.recentCheckins(userId, fromPhone, env),
    now.getTime()
  );
  if (!match) return null;

  const { checkin, refs } = match;
  const resolved = resolveCommand(parsed, checkin, refs);
  if (resolved.kind === 'ignore') return null;
  if (resolved.kind === 'reply') return resolved.message;
  if (resolved.kind === 'prompt') {
    await store.setPendingAction(checkin.id, {
      action: resolved.action,
      ...(resolved.snoozeMs !== undefined ? { snoozeMs: resolved.snoozeMs } : {}),
      promptedAt: now.toISOString(),
    });
    log.info(
      { userId, checkinId: checkin.id, action: resolved.action, itemCount: refs.length },
      'SMS quick-dismiss disambiguation prompted'
    );
    return formatDisambiguator(refs.length);
  }

  const mutated = await store.applyAction(
    userId,
    resolved.targets,
    resolved.action,
    now,
    resolved.snoozeMs
  );
  if (checkin.pendingQuickAction) await store.setPendingAction(checkin.id, null);
  if (mutated === 0) return null;

  const stores = [...new Set(resolved.targets.map((t) => t.store))];
  log.info(
    { userId, checkinId: checkin.id, action: resolved.action, count: mutated, stores },
    'SMS quick-dismiss applied'
  );
  return formatQuickDismissReply(checkin.personaId, resolved.action, mutated, resolved.snoozeMs);
}
