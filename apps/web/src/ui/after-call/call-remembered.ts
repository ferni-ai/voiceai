/**
 * Call-remembered facts: web client parity with iOS CallRemembered.swift.
 *
 * Talks to the verified caller's post-call memory routes (MEMORY_VIEW=on):
 * - GET    /api/memories/from-call?since=<call start, epoch ms>
 * - PATCH  /api/memories/remembered/:id   { "value": "..." }   ("Not quite")
 * - DELETE /api/memories/remembered/:id                        ("Forget")
 *
 * @module ui/after-call/call-remembered
 */

import { apiDelete, apiGet, apiPatch } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';

const log = createLogger('CallRemembered');

/** Maximum items shown on the after-call card (matches server MAX_ITEMS). */
export const MAX_CALL_REMEMBERED = 3;
/** Maximum characters for an inline correction (matches server MAX_CORRECTION_CHARS). */
export const MAX_CORRECTION_CHARS = 200;
/** Delay before re-polling GET /api/memories/from-call while extraction settles (matches iOS 4s). */
export const REMEMBERED_RETRY_DELAY_MS = 4_000;

const FACT_ID = /^[A-Za-z0-9_-]{1,200}$/;

export interface RememberedCallItem {
  id: string;
  /** "you", or who the fact is about. */
  subject: string;
  /** "key: value", or just the value. */
  detail: string;
}

export type FetchCallRememberedResult =
  | { status: 'ok'; items: RememberedCallItem[] }
  | { status: 'unavailable' }
  | { status: 'error' };

export type ForgetCallRememberedOutcome = 'done' | 'gone' | 'failed';

export type CorrectCallRememberedResult =
  | { status: 'corrected'; fact: RememberedCallItem }
  | { status: 'not-kept' }
  | { status: 'gone' }
  | { status: 'failed' };

/** Fact ids as the server accepts them; anything else never reaches a URL path. */
export function isValidFactId(id: string): boolean {
  return FACT_ID.test(id);
}

/** Split "dog name: Biscuit" into { key: "dog name", value: "Biscuit" }. */
export function splitDetail(detail: string): { key: string | null; value: string } {
  const colon = detail.indexOf(': ');
  if (colon === -1) return { key: null, value: detail };
  return { key: detail.slice(0, colon), value: detail.slice(colon + 2) };
}

/** Display sentence matching iOS RememberCard: detail, prefixed with subject unless "you". */
export function formatRememberedSentence(item: Pick<RememberedCallItem, 'subject' | 'detail'>): string {
  const line = item.subject.toLowerCase() === 'you' ? item.detail : `${item.subject}: ${item.detail}`;
  return line.length > 0 ? line.charAt(0).toUpperCase() + line.slice(1) : '';
}

/** Clean a correction as the server will store it, or null if empty or over the limit. */
export function cleanCorrection(value: string): string | null {
  const clean = value
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length === 0 || clean.length > MAX_CORRECTION_CHARS ? null : clean;
}

function parseItem(raw: unknown): RememberedCallItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  if (
    typeof candidate.id !== 'string' ||
    !isValidFactId(candidate.id) ||
    typeof candidate.subject !== 'string' ||
    typeof candidate.detail !== 'string'
  ) {
    return null;
  }
  const subject = candidate.subject.trim();
  const detail = candidate.detail.trim();
  if (!subject || !detail) return null;
  return { id: candidate.id, subject, detail };
}

/** Fetch up to three newly remembered facts learned since `callStartedAt` (epoch ms). */
export async function fetchCallRemembered(callStartedAt: number): Promise<FetchCallRememberedResult> {
  if (!Number.isFinite(callStartedAt) || callStartedAt <= 0) {
    return { status: 'ok', items: [] };
  }
  const since = String(Math.floor(callStartedAt));
  const res = await apiGet<{ items?: unknown }>(
    '/api/memories/from-call',
    { since },
    { maxRetries: 0, timeout: 6_000 }
  ).catch((error: unknown) => {
    log.warn('Call remembered fetch failed', { error: String(error) });
    return null;
  });

  if (!res) return { status: 'error' };
  if (res.status === 404 || res.status === 401) return { status: 'unavailable' };
  if (!res.ok || !Array.isArray(res.data?.items)) return { status: 'error' };

  const items = res.data.items
    .map(parseItem)
    .filter((item): item is RememberedCallItem => item !== null)
    .slice(0, MAX_CALL_REMEMBERED);
  return { status: 'ok', items };
}

/** Forget one remembered fact via DELETE /api/memories/remembered/:id. */
export async function forgetCallRemembered(id: string): Promise<ForgetCallRememberedOutcome> {
  if (!isValidFactId(id)) return 'failed';
  const res = await apiDelete(`/api/memories/remembered/${id}`, undefined, {
    maxRetries: 0,
    timeout: 8_000,
  }).catch((error: unknown) => {
    log.warn('Forget remembered fact failed', { error: String(error) });
    return null;
  });
  if (!res) return 'failed';
  if (res.ok) return 'done';
  return res.status === 404 ? 'gone' : 'failed';
}

/** Correct one remembered fact via PATCH /api/memories/remembered/:id { value }. */
export async function correctCallRemembered(
  id: string,
  value: string
): Promise<CorrectCallRememberedResult> {
  if (!isValidFactId(id)) return { status: 'failed' };
  const clean = cleanCorrection(value);
  if (!clean) return { status: 'failed' };

  const res = await apiPatch<{ fact?: unknown; status?: string }>(
    `/api/memories/remembered/${id}`,
    { value: clean },
    { maxRetries: 0, timeout: 8_000 }
  ).catch((error: unknown) => {
    log.warn('Correct remembered fact failed', { error: String(error) });
    return null;
  });

  if (!res) return { status: 'failed' };
  if (res.ok) {
    if (res.data?.status === 'not-kept') return { status: 'not-kept' };
    const fact = parseItem(res.data?.fact);
    return fact ? { status: 'corrected', fact } : { status: 'failed' };
  }
  return res.status === 404 ? { status: 'gone' } : { status: 'failed' };
}
