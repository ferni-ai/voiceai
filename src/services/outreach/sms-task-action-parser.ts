/**
 * Concise SMS reply parser and persona-voiced reply formatter (Wave 0 PR C0.2).
 *
 * @module services/outreach/sms-task-action-parser
 */

import { closeFromReply } from '../follow-through/index.js';
import type { QuickDismissAction } from './sms-task-actions-store.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const SNOOZE_DEFAULT_MS = DAY_MS;

const NEGATED = /\b(not|haven'?t|hasn'?t|didn'?t|never|couldn'?t|wasn'?t|don'?t|won'?t|can'?t)\b/i;
const NEGATED_DROP = /\b(don'?t|do not|never|not)\s+(drop|delete|cancel|forget)\b/i;
const INDEX_ONLY_RE = /^(?:(?:number|#)\s*)?([1-9])$/i;
const DROP_ALL_RE =
  /^(?:drop|delete|clear|cancel|forget)\s+all(?:\s+(?:of\s+)?(?:them|these|those))?$|^stop\s+reminding\s+me\s+about\s+(?:all|everything)$/i;
const DROP_INDEX_RE = /^(?:drop|delete|cancel|forget)\s+(?:#\s*)?([1-9])$/i;
const DROP_SINGLE_RE =
  /^(?:drop(?:\s+(?:it|this|that))?|delete(?:\s+(?:it|this|that))?|forget\s+(?:it|this|that|about\s+(?:it|this|that))|stop\s+reminding\s+me(?:\s+about\s+(?:it|this|that))?|never\s?mind|cancel(?:\s+(?:it|this|that))?)$/i;
const DONE_ALL_RE = /^(?:done|finished|completed)\s+all$/i;
const DONE_INDEX_RE = /^(?:done|finished|completed|did)\s+(?:#\s*)?([1-9])$/i;
const DONE_SINGLE_RE =
  /^(?:done|did\s+it|i\s+did(?:\s+it)?|already\s+did(?:\s+it)?|finished(?:\s+it)?|completed(?:\s+it)?|got\s+it\s+done|took\s+care\s+of\s+(?:it|that))$/i;
const SNOOZE_DUR_RE =
  /^snooze(?:\s+(?:(all)|(?:#\s*)?([1-9])))?(?:\s+for)?\s+(\d+)\s*(h|hr|hrs|hours?|d|days?|w|wk|wks|weeks?)$/i;
const SNOOZE_ALL_RE = /^(?:snooze|later|tomorrow)\s+all$/i;
const SNOOZE_INDEX_RE = /^snooze\s+(?:#\s*)?([1-9])$/i;
const SNOOZE_TOMORROW_RE =
  /^(?:snooze|tomorrow|snooze\s+(?:it|this|that)|snooze\s+until\s+tomorrow)$/i;
const SNOOZE_NEXT_WEEK_RE = /^(?:next\s+week|snooze\s+(?:until\s+)?next\s+week)$/i;

interface ParsedQuickAction {
  readonly kind: 'action';
  readonly action: QuickDismissAction;
  readonly index?: number;
  readonly all?: boolean;
  readonly snoozeMs?: number;
}

export type ParsedSmsCommand =
  ParsedQuickAction | { readonly kind: 'index-only'; readonly index: number } | null;

function parseSnoozeDuration(amount: number, unit: string): number {
  const u = unit.toLowerCase();
  const raw = u.startsWith('h')
    ? amount * HOUR_MS
    : u.startsWith('w')
      ? amount * 7 * DAY_MS
      : amount * DAY_MS;
  return Number.isFinite(raw) ? Math.min(14 * DAY_MS, Math.max(HOUR_MS, Math.round(raw))) : DAY_MS;
}

function parseDrop(clean: string): ParsedQuickAction | null {
  if (NEGATED_DROP.test(clean)) return null;
  if (DROP_ALL_RE.test(clean)) return { kind: 'action', action: 'drop', all: true };
  const m = DROP_INDEX_RE.exec(clean);
  if (m) return { kind: 'action', action: 'drop', index: Number(m[1]) };
  return DROP_SINGLE_RE.test(clean) ? { kind: 'action', action: 'drop' } : null;
}

function parseDone(clean: string): ParsedQuickAction | null {
  if (DONE_ALL_RE.test(clean)) return { kind: 'action', action: 'done', all: true };
  const m = DONE_INDEX_RE.exec(clean);
  if (m) return { kind: 'action', action: 'done', index: Number(m[1]) };
  return DONE_SINGLE_RE.test(clean) && closeFromReply(clean) !== 'replan'
    ? { kind: 'action', action: 'done' }
    : null;
}

function parseSnooze(clean: string): ParsedQuickAction | null {
  const dur = SNOOZE_DUR_RE.exec(clean);
  if (dur) {
    return {
      kind: 'action',
      action: 'snooze',
      snoozeMs: parseSnoozeDuration(Number(dur[3]), dur[4]),
      ...(dur[1] ? { all: true } : {}),
      ...(dur[2] ? { index: Number(dur[2]) } : {}),
    };
  }
  if (SNOOZE_ALL_RE.test(clean)) {
    return { kind: 'action', action: 'snooze', all: true, snoozeMs: SNOOZE_DEFAULT_MS };
  }
  const idx = SNOOZE_INDEX_RE.exec(clean);
  if (idx) {
    return { kind: 'action', action: 'snooze', index: Number(idx[1]), snoozeMs: SNOOZE_DEFAULT_MS };
  }
  if (/^later$/i.test(clean)) return { kind: 'action', action: 'snooze', snoozeMs: 4 * HOUR_MS };
  if (SNOOZE_NEXT_WEEK_RE.test(clean)) {
    return { kind: 'action', action: 'snooze', snoozeMs: 7 * DAY_MS };
  }
  return SNOOZE_TOMORROW_RE.test(clean)
    ? { kind: 'action', action: 'snooze', snoozeMs: SNOOZE_DEFAULT_MS }
    : null;
}

export function parseQuickDismissReply(body: string): ParsedSmsCommand {
  const trimmed = body.trim();
  if (!trimmed || trimmed.length > 80) return null;
  const clean = trimmed
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;
  const idxOnly = INDEX_ONLY_RE.exec(clean);
  if (idxOnly) return { kind: 'index-only', index: Number(idxOnly[1]) };
  const drop = parseDrop(clean);
  if (drop) return drop;
  if (NEGATED.test(clean)) return null;
  return parseDone(clean) ?? parseSnooze(clean);
}

export function formatDisambiguator(itemCount: number): string {
  const range = itemCount === 2 ? '1 or 2' : `1 to ${itemCount}`;
  return `Which one — ${range}? Or reply 'drop all'.`;
}

function snoozeLabel(snoozeMs: number): string {
  if (snoozeMs < DAY_MS) return 'later today';
  const days = Math.round(snoozeMs / DAY_MS);
  if (days === 1) return 'tomorrow';
  return days === 7 ? 'next week' : `in ${days} days`;
}

function formatDoneReply(personaId: string | undefined, count: number): string {
  if (personaId === 'maya-santos' || personaId === 'maya') {
    return count > 1 ? `Checked all ${count} off. Nice work.` : 'Checked off. Nice work.';
  }
  if (personaId === 'alex-chen' || personaId === 'alex') {
    return count > 1 ? `Got it, marked all ${count} done.` : 'Got it, marked done.';
  }
  return count > 1 ? `Got it, marked all ${count} done.` : 'Got it, marked that done.';
}

export function formatQuickDismissReply(
  personaId: string | undefined,
  action: QuickDismissAction,
  count: number,
  snoozeMs = SNOOZE_DEFAULT_MS
): string {
  if (action === 'done') return formatDoneReply(personaId, count);
  const isMaya = personaId === 'maya-santos' || personaId === 'maya';
  if (action === 'drop') {
    if (isMaya) return count > 1 ? `Cleared all ${count} off your list.` : 'Cleared off your list.';
    return count > 1
      ? `Dropped all ${count}. Won't bring them up again.`
      : "Dropped. Won't bring it up again.";
  }
  const verb = personaId === 'alex-chen' || personaId === 'alex' ? 'circle back' : 'check back';
  const when = snoozeLabel(snoozeMs);
  return count > 1
    ? `Snoozed all ${count}. I'll ${verb} ${when}.`
    : `Snoozed. I'll ${verb} ${when}.`;
}
