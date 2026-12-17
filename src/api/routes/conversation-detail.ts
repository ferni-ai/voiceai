/**
 * Conversation detail loader for GET /api/conversations/:id.
 *
 * @module api/routes/conversation-detail
 */
import { DISPLAY_NAMES, toCanonical } from '../../personas/identity/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';

const MAX_TURN_PREVIEWS = 50;
const MAX_TURN_PREVIEW_CHARS = 300;

interface TurnPreview {
  id: string;
  role: string;
  preview: string;
  timestamp?: string;
}

export interface ConversationDetail {
  id: string;
  date?: string;
  personaId: string;
  personaName: string;
  duration: number;
  messageCount: number;
  summary: string;
  topicsDiscussed: string[];
  highlights: string[];
  insights: string[];
  turns: TurnPreview[];
}

function toIsoDate(value: unknown): string | undefined {
  const date = (value as { toDate?: () => Date } | null)?.toDate?.() ?? value;
  if (date instanceof Date && !Number.isNaN(date.getTime())) return date.toISOString();
  if (typeof date === 'string' && !Number.isNaN(Date.parse(date))) {
    return new Date(date).toISOString();
  }
  return undefined;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
        .map((v) => v.trim())
    : [];
}

function dedupe(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const s = raw.trim();
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
  }
  return out;
}

async function resolveSummaryForCall(
  userRef: FirebaseFirestore.DocumentReference,
  conversationId: string,
  sessionId: unknown
): Promise<Record<string, unknown> | null> {
  const direct = await userRef
    .collection('summaries')
    .doc(conversationId)
    .get()
    .catch(() => null);
  if (direct?.exists && typeof direct.data()?.forgottenAt !== 'string') {
    return (direct.data() as Record<string, unknown>) ?? null;
  }
  const recent = await userRef
    .collection('summaries')
    .orderBy('timestamp', 'desc')
    .limit(30)
    .get()
    .catch(() => ({ docs: [] as Array<{ id: string; data: () => Record<string, unknown> }> }));
  const matched = recent.docs.find((d) => {
    const sd = d.data();
    return (
      typeof sd.forgottenAt !== 'string' &&
      (d.id === conversationId ||
        sd.conversationId === conversationId ||
        sd.sessionId === conversationId ||
        (typeof sessionId === 'string' && sd.sessionId === sessionId))
    );
  });
  return matched ? matched.data() : null;
}

async function readTurnPreviews(
  convRef: FirebaseFirestore.DocumentReference
): Promise<TurnPreview[]> {
  const snap = await convRef
    .collection('turns')
    .orderBy('timestamp', 'asc')
    .limit(MAX_TURN_PREVIEWS)
    .get()
    .catch(async () => convRef.collection('turns').limit(MAX_TURN_PREVIEWS).get())
    .catch(() => ({ docs: [] as Array<{ id: string; data: () => Record<string, unknown> }> }));
  return snap.docs
    .map((d): TurnPreview | null => {
      const td = d.data();
      const content = typeof td.content === 'string' ? td.content.trim() : '';
      if (!content) return null;
      const ts = toIsoDate(td.timestamp);
      return {
        id: d.id,
        role: typeof td.role === 'string' ? td.role : 'unknown',
        preview:
          content.length > MAX_TURN_PREVIEW_CHARS
            ? `${content.slice(0, MAX_TURN_PREVIEW_CHARS)}...`
            : content,
        ...(ts && { timestamp: ts }),
      };
    })
    .filter((t): t is TurnPreview => t !== null);
}

export async function loadConversationDetail(
  userId: string,
  conversationId: string
): Promise<ConversationDetail | null> {
  const db = getFirestoreDb();
  let detail: ConversationDetail | null = null;

  if (db) {
    const userRef = db.collection('bogle_users').doc(userId);
    const convRef = userRef.collection('conversations').doc(conversationId);
    const convSnap = await convRef.get();
    if (convSnap.exists) {
      const data = convSnap.data() ?? {};
      const startIso = toIsoDate(data.startedAt);
      const endIso = toIsoDate(data.endedAt);
      const personaId = typeof data.personaId === 'string' ? data.personaId : 'ferni';
      const canonical = toCanonical(personaId);
      const personaName = canonical ? DISPLAY_NAMES[canonical] : personaId;
      const duration =
        startIso && endIso
          ? Math.max(0, Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60_000))
          : 0;
      let summary = typeof data.summary === 'string' ? data.summary.trim() : '';
      let topicsDiscussed: string[] = [];
      let highlights: string[] = summary ? [summary] : [];
      let insights: string[] = [];

      const [summaryData, turns] = await Promise.all([
        resolveSummaryForCall(userRef, conversationId, data.sessionId),
        readTurnPreviews(convRef),
      ]);

      if (summaryData) {
        const keyPoints = dedupe([
          ...stringList(summaryData.keyPoints),
          ...stringList(summaryData.keyMoments),
        ]);
        const sumText =
          typeof summaryData.summary === 'string' && summaryData.summary.trim()
            ? summaryData.summary.trim()
            : keyPoints[0] || '';
        if (sumText && !summary) summary = sumText;
        topicsDiscussed = dedupe([
          ...topicsDiscussed,
          ...stringList(summaryData.mainTopics),
          ...stringList(summaryData.topics),
        ]);
        insights = dedupe([
          ...insights,
          ...stringList(summaryData.insights),
          ...stringList(summaryData.decisionsReached),
        ]);
        highlights = dedupe([...highlights, ...(sumText ? [sumText] : []), ...keyPoints]);
      }

      detail = {
        id: conversationId,
        ...(startIso && { date: startIso }),
        personaId,
        personaName,
        duration,
        messageCount: typeof data.turnCount === 'number' ? data.turnCount : 0,
        summary,
        topicsDiscussed,
        highlights,
        insights,
        turns,
      };
    }
  }

  if (!detail) {
    const { getConversationHistoryService } =
      await import('../../services/stores/conversation-history.js');
    const fallback = await getConversationHistoryService().getSession(userId, conversationId);
    if (!fallback) return null;
    detail = {
      id: conversationId,
      date: fallback.date,
      personaId: fallback.personaId,
      personaName: fallback.personaName,
      duration: fallback.duration,
      messageCount: fallback.messageCount,
      summary: fallback.summary || fallback.highlights[0] || '',
      topicsDiscussed: fallback.topicsDiscussed,
      highlights: fallback.highlights,
      insights: fallback.insights,
      turns: [],
    };
  }

  const { forgottenPassageCheck, remembered } = await import('../../memory/index.js');
  const forgotten = await forgottenPassageCheck(userId, 'conversations');
  if (forgotten) {
    const keep = (list: string[]): string[] => remembered(list, forgotten, (t) => t);
    detail = {
      ...detail,
      summary: detail.summary ? (keep([detail.summary])[0] ?? '') : '',
      topicsDiscussed: keep(detail.topicsDiscussed),
      highlights: keep(detail.highlights),
      insights: keep(detail.insights),
      turns: remembered(detail.turns, forgotten, (t) => t.preview),
    };
  }

  return detail;
}
