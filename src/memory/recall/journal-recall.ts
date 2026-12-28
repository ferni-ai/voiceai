/**
 * Chronicle (`bogle_users/{uid}/journal`) search and passive voice recall.
 * Bounded, fail-closed reader: skips entries marked `forgottenAt` or matching
 * forgotten topics, and returns `[]` if forgotten topics cannot be read (`null`).
 *
 * @module memory/recall/journal-recall
 */

import type { Firestore } from '@google-cloud/firestore';
import { getFirestoreDatabase } from '../../config/environment.js';
import { isMemberIdentity } from '../../services/identity/member-identity.js';
import { createLogger } from '../../utils/safe-logger.js';
import { sharedFirestore } from '../../utils/shared-firestore.js';
import { isForgottenPassage } from '../domain/forgotten.js';
import { asQuotedLine } from './call-summaries.js';
import { forgottenInProcess, forgottenTopicsOrNull, isForgotten } from './forget.js';
import { contentWords } from './session-recall.js';

const log = createLogger({ module: 'journal-recall' });
const MAX_JOURNAL_SCAN = 100;
const MAX_PREVIEW_CHARS = 240;
const FORGOTTEN_WAIT_MS = 5000;

interface JournalRecallDeps {
  db?: () => Firestore | null;
  forgotten?: (userId: string) => Promise<string[] | null>;
  forgottenNow?: (userId: string) => string[];
}

interface JournalBase {
  id: string;
  title?: string;
  tags: string[];
  source?: string;
  mood?: string;
}

interface RawJournalEntry extends JournalBase {
  createdAtIso: string;
  createdAtMs: number;
  content: string;
  transcript?: string;
  wholeText: string;
}

interface JournalSearchMatch extends JournalBase {
  createdAt: string;
  preview: string;
  score: number;
}

type JournalHighlight = Pick<
  JournalSearchMatch,
  'id' | 'createdAt' | 'title' | 'preview' | 'tags'
> & { snippet: string };

const clampLimit = (limit: number, fallback: number, max: number): number =>
  Number.isFinite(limit) && limit >= 1 ? Math.min(Math.trunc(limit), max) : fallback;

function toTimestamp(value: unknown): { iso: string; ms: number } {
  const raw = (value as { toDate?: () => Date } | null)?.toDate?.() ?? value;
  const date =
    raw instanceof Date
      ? raw
      : typeof raw === 'string' || typeof raw === 'number'
        ? new Date(raw)
        : null;
  const ok = date !== null && !Number.isNaN(date.getTime());
  return ok
    ? { iso: date.toISOString(), ms: date.getTime() }
    : { iso: new Date(0).toISOString(), ms: 0 };
}

const stringList = (v: unknown): string[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim())
    : [];

const flattenText = (text: string): string =>
  text
    .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function safePreview(text: string): string {
  const flat = flattenText(text);
  if (flat.length <= MAX_PREVIEW_CHARS) return flat;
  const budget = MAX_PREVIEW_CHARS - 1;
  const cut = flat.lastIndexOf(' ', budget);
  return `${flat.slice(0, cut > Math.floor(budget * 0.5) ? cut : budget).trimEnd()}…`;
}

function extractEntry(id: string, data: Record<string, unknown>): RawJournalEntry | null {
  if (data.forgottenAt !== undefined && data.forgottenAt !== null) return null;
  const rawContent = [data.content, data.entry].find((v): v is string => typeof v === 'string');
  const content = flattenText(rawContent ?? '');
  const transcript = typeof data.transcript === 'string' ? flattenText(data.transcript) : undefined;
  const title =
    typeof data.title === 'string' && data.title.trim() ? flattenText(data.title) : undefined;
  const tags = [
    ...new Set([
      ...stringList(data.tags),
      ...stringList(data.themes),
      ...stringList(data.keywords),
    ]),
  ];
  const wholeText = [title, content, transcript, ...tags, ...stringList(data.emotions)]
    .filter(Boolean)
    .join(' \n ');
  if (!wholeText) return null;
  const { iso, ms } = toTimestamp(data.createdAt ?? data.updatedAt);
  return {
    id,
    createdAtIso: iso,
    createdAtMs: ms,
    title,
    content,
    transcript,
    tags,
    wholeText,
    source: typeof data.source === 'string' ? data.source : undefined,
    mood: typeof data.mood === 'string' ? data.mood : undefined,
  };
}

async function readForgottenOrNull(
  userId: string,
  deps?: JournalRecallDeps
): Promise<string[] | null> {
  const reader = deps?.forgotten ?? (async (uid: string) => forgottenTopicsOrNull(uid));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), FORGOTTEN_WAIT_MS);
  });
  try {
    const topics = await Promise.race([reader(userId), timeout]);
    if (!Array.isArray(topics) || !topics.every((t) => typeof t === 'string')) return null;
    return [...new Set([...topics, ...(deps?.forgottenNow ?? forgottenInProcess)(userId)])];
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function defaultJournalDb(): Firestore | null {
  try {
    return sharedFirestore({
      // Pin shared client to the configured Firestore database
      ignoreUndefinedProperties: true,
      databaseId: getFirestoreDatabase(),
    });
  } catch {
    return null;
  }
}

async function loadRememberedJournalEntries(
  userId: string,
  deps?: JournalRecallDeps
): Promise<RawJournalEntry[]> {
  if (!isMemberIdentity(userId) || userId.trim().toLowerCase() === 'guest') return [];
  const db = (deps?.db ?? defaultJournalDb)();
  if (!db) return [];
  const forgotten = await readForgottenOrNull(userId, deps);
  if (forgotten === null) {
    log.warn(
      { userId: userId.slice(0, 8) },
      'Forgotten topics unreadable: skipping journal recall'
    );
    return [];
  }
  try {
    const snap = await db
      .collection(`bogle_users/${userId}/journal`)
      .orderBy('createdAt', 'desc')
      .limit(MAX_JOURNAL_SCAN)
      .get();
    const entries: RawJournalEntry[] = [];
    for (const doc of snap.docs) {
      const parsed = extractEntry(doc.id, (doc.data() ?? {}) as Record<string, unknown>);
      const hidden =
        parsed &&
        forgotten.length > 0 &&
        (isForgotten(parsed.wholeText, forgotten) ||
          isForgottenPassage(parsed.wholeText, forgotten));
      if (parsed && !hidden) entries.push(parsed);
    }
    return entries;
  } catch (err) {
    log.warn(
      { error: err instanceof Error ? err.name : 'unknown', userId: userId.slice(0, 8) },
      'Failed to read journal entries for recall'
    );
    return [];
  }
}

function queryTokens(query: string): string[] {
  const words = [...contentWords(query)];
  if (words.length > 0) return words;
  const fallback = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/);
  return [...new Set(fallback.filter((t) => t.length >= 2))];
}

function scoreEntry(entry: RawJournalEntry, q: string, tokens: string[]): number {
  const title = (entry.title ?? '').toLowerCase();
  const body = `${entry.content} ${entry.transcript ?? ''}`.toLowerCase();
  const tags = entry.tags.join(' ').toLowerCase();
  let score = 0;
  for (const t of tokens) {
    if (title.includes(t)) score += 3;
    if (tags.includes(t)) score += 2.5;
    if (body.includes(t)) score += 1.5;
  }
  if (q.length >= 3 && (title.includes(q) || tags.includes(q) || body.includes(q))) score += 4;
  return score;
}

const formatDay = (iso: string): string => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > 0
    ? new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    : 'recent';
};

function toHighlight(
  id: string,
  createdAt: string,
  title: string | undefined,
  preview: string,
  tags: string[]
): JournalHighlight {
  const label = title ? `${formatDay(createdAt)} (${title})` : formatDay(createdAt);
  return {
    id,
    createdAt,
    ...(title && { title }),
    preview,
    snippet: `From their journal on ${label}: ${asQuotedLine(preview)}`,
    tags,
  };
}

/** Searches `bogle_users/{uid}/journal` by keyword relevance, failing closed on forgotten topics. */
export async function searchJournalEntries(
  userId: string,
  query: string,
  limit = 5,
  deps?: JournalRecallDeps
): Promise<JournalSearchMatch[]> {
  const normalizedQuery = flattenText(query).toLowerCase();
  const tokens = queryTokens(normalizedQuery);
  if (!normalizedQuery || tokens.length === 0) return [];
  const entries = await loadRememberedJournalEntries(userId, deps);
  if (entries.length === 0) return [];

  return entries
    .map((entry) => ({ entry, score: scoreEntry(entry, normalizedQuery, tokens) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || b.entry.createdAtMs - a.entry.createdAtMs)
    .slice(0, clampLimit(limit, 5, 20))
    .map(({ entry, score }) => ({
      id: entry.id,
      createdAt: entry.createdAtIso,
      ...(entry.title && { title: entry.title }),
      preview: safePreview(entry.content || entry.transcript || entry.title || ''),
      tags: entry.tags,
      ...(entry.source && { source: entry.source }),
      ...(entry.mood && { mood: entry.mood }),
      score,
    }));
}

/** Returns concise quoted journal highlights suitable for passive recall injection. */
export async function recallRecentJournalHighlights(
  userId: string,
  query?: string,
  limit = 3,
  deps?: JournalRecallDeps
): Promise<JournalHighlight[]> {
  const maxResults = clampLimit(limit, 3, 10);
  const trimmedQuery = typeof query === 'string' ? flattenText(query) : '';
  if (trimmedQuery) {
    const matches = await searchJournalEntries(userId, trimmedQuery, maxResults, deps);
    return matches.map((m) => toHighlight(m.id, m.createdAt, m.title, m.preview, m.tags));
  }
  const entries = await loadRememberedJournalEntries(userId, deps);
  return entries.slice(0, maxResults).map((e) => {
    const preview = safePreview(e.content || e.transcript || e.title || '');
    return toHighlight(e.id, e.createdAtIso, e.title, preview, e.tags);
  });
}
