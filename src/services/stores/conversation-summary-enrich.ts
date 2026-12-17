/**
 * Enrich voice-agent conversation records with bogle_users/{uid}/summaries.
 *
 * @module services/stores/conversation-summary-enrich
 */
import type { ConversationSession } from './conversation-history.js';

export interface EnrichableCall {
  session: ConversationSession;
  startMs: number;
  endMs?: number;
  sessionId?: string;
}

const HANGUP_MATCH_MS = 5 * 60_000;

function toMillis(value: unknown): number | undefined {
  const date = (value as { toDate?: () => Date } | null)?.toDate?.() ?? value;
  const ms = date instanceof Date ? date.getTime() : Date.parse(String(date));
  return Number.isFinite(ms) ? ms : undefined;
}

function toStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
        .map((v) => v.trim())
    : [];
}

export function dedupeStrings(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const item = raw.trim();
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function applySummaryToSession(
  session: ConversationSession,
  summaryDoc: Record<string, unknown>
): void {
  const topics = dedupeStrings([
    ...session.topicsDiscussed,
    ...toStrings(summaryDoc.mainTopics),
    ...toStrings(summaryDoc.topics),
  ]);
  const keyPoints = dedupeStrings([
    ...toStrings(summaryDoc.keyPoints),
    ...toStrings(summaryDoc.keyMoments),
  ]);
  const insights = dedupeStrings([
    ...session.insights,
    ...toStrings(summaryDoc.insights),
    ...toStrings(summaryDoc.decisionsReached),
  ]);
  const summaryText =
    typeof summaryDoc.summary === 'string' && summaryDoc.summary.trim()
      ? summaryDoc.summary.trim()
      : keyPoints[0] || session.summary;
  const highlights = dedupeStrings([
    ...session.highlights,
    ...(summaryText ? [summaryText] : []),
    ...keyPoints,
  ]);
  if (summaryText) session.summary = summaryText;
  session.topicsDiscussed = topics;
  session.insights = insights;
  session.highlights = highlights;
}

export async function enrichCallsWithSummaries(
  userRef: FirebaseFirestore.DocumentReference,
  calls: EnrichableCall[],
  summaryDocs: ReadonlyArray<{ id: string; data: () => Record<string, unknown> }>
): Promise<void> {
  const summaries = summaryDocs
    .map((d) => ({ id: d.id, data: d.data(), timestampMs: toMillis(d.data().timestamp) }))
    .filter((s) => typeof s.data.forgottenAt !== 'string');

  const usedSummaryIds = new Set<string>();
  const unmatched: EnrichableCall[] = [];

  for (const call of calls) {
    const byId = summaries.find(
      (s) =>
        !usedSummaryIds.has(s.id) &&
        (s.id === call.session.id ||
          s.data.conversationId === call.session.id ||
          s.data.sessionId === call.session.id ||
          (call.sessionId !== undefined && s.data.sessionId === call.sessionId))
    );
    if (byId) {
      usedSummaryIds.add(byId.id);
      applySummaryToSession(call.session, byId.data);
    } else {
      unmatched.push(call);
    }
  }

  if (unmatched.length === 0) return;

  const summariesCol = userRef.collection('summaries');
  const directDocs = await Promise.all(
    unmatched.slice(0, 20).map((c) =>
      summariesCol
        .doc(c.session.id)
        .get()
        .catch(() => null)
    )
  );
  unmatched.forEach((call, idx) => {
    const direct = directDocs[idx];
    if (direct?.exists) {
      const d = direct.data() as Record<string, unknown> | undefined;
      if (d && typeof d.forgottenAt !== 'string') {
        applySummaryToSession(call.session, d);
        return;
      }
    }
    const anchorMs = call.endMs ?? call.startMs;
    const byTime = summaries.find(
      (s) =>
        !usedSummaryIds.has(s.id) &&
        s.timestampMs !== undefined &&
        Math.abs(s.timestampMs - anchorMs) <= HANGUP_MATCH_MS
    );
    if (byTime) {
      usedSummaryIds.add(byTime.id);
      applySummaryToSession(call.session, byTime.data);
    }
  });
}
