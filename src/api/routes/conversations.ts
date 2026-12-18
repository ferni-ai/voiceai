/**
 * Conversations Routes
 *
 * GET /api/conversations - Get conversation history (no-store so new calls show immediately)
 * GET /api/conversations/:id - Get verified caller's call detail with bounded turn previews
 * POST /api/conversations - Record a finished conversation (sent by the web app on hang-up)
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { createLogger } from '../../utils/safe-logger.js';
import { optionalAuthAsync } from '../auth-middleware.js';
import { parseBody, parsePositiveInt, requireUserId, sendError, sendJSON } from '../helpers.js';
import { API_ERRORS } from '../error-messages.js';
import { loadConversationDetail } from './conversation-detail.js';

const log = createLogger({ module: 'ConversationsAPI' });
const CONVERSATION_DETAIL_ROUTE = /^\/api\/conversations\/([A-Za-z0-9_-]{1,200})$/;

/**
 * GET /api/conversations - Get conversation history
 */
export async function handleGetConversations(
  req: IncomingMessage,
  res: ServerResponse,
  parsedUrl: URL
): Promise<void> {
  const userId = requireUserId(req, res, parsedUrl);
  if (!userId) return;

  try {
    const limit = parsePositiveInt(parsedUrl.searchParams.get('limit'), 50, 500);

    const { getConversationHistoryService } =
      await import('../../services/stores/conversation-history.js');
    const historyService = getConversationHistoryService();
    const data = await rememberedHistory(userId, await historyService.getHistory(userId, limit));

    // Never HTTP-cached: new calls must appear immediately after hang-up.
    sendJSON(res, data);
  } catch (err) {
    log.error({ error: err, userId }, 'Failed to get conversations');
    sendError(res, API_ERRORS.CONVERSATIONS_FETCH_FAILED, 500);
  }
}

/**
 * GET /api/conversations/:id - Verified caller's call detail with bounded turn previews.
 */
async function handleGetConversationDetail(
  req: IncomingMessage,
  res: ServerResponse,
  parsedUrl: URL,
  conversationId: string
): Promise<void> {
  const userId = requireUserId(req, res, parsedUrl);
  if (!userId) return;

  try {
    const detail = await loadConversationDetail(userId, conversationId);
    if (!detail) {
      sendError(res, 'Conversation not found', 404);
      return;
    }
    sendJSON(res, detail);
  } catch (err) {
    // Never log raw conversation content or PII; log only opaque ids + error class.
    log.error(
      { error: err instanceof Error ? err.name : 'unknown', conversationId },
      'Failed to get conversation detail'
    );
    sendError(res, API_ERRORS.CONVERSATIONS_FETCH_FAILED, 500);
  }
}

/** The words a listed call carries (ConversationSession). */
interface SessionText {
  summary?: string;
  insights: string[];
  highlights: string[];
  topicsDiscussed: string[];
}

/**
 * The history less each summary, highlight, insight and topic about something the caller asked
 * Ferni to forget (FORGET_EVERY_READER on; off, it is returned as read). The row stays: the call
 * happened. All four read as passages (forgottenPassageCheck), as recall reads call summaries.
 */
async function rememberedHistory<H extends { sessions: SessionText[]; insightCount: number }>(
  userId: string,
  data: H
): Promise<H> {
  const { forgottenPassageCheck, remembered } = await import('../../memory/index.js');
  const forgotten = await forgottenPassageCheck(userId, 'conversations');
  if (!forgotten) return data;
  const keep = (texts: string[]): string[] => remembered(texts, forgotten, (t) => t);
  const sessions = data.sessions.map((s) => {
    const next = {
      ...s,
      insights: keep(s.insights),
      highlights: keep(s.highlights),
      topicsDiscussed: keep(s.topicsDiscussed),
    };
    if (typeof s.summary === 'string' && keep([s.summary]).length === 0) {
      delete next.summary;
    }
    return next;
  });
  return { ...data, sessions, insightCount: sessions.reduce((n, s) => n + s.insights.length, 0) };
}

/** The session summary the web app's conversation tracker sends on hang-up. */
export interface RecordConversationBody {
  session: {
    personaId: string;
    personaName: string;
    duration: number;
    messageCount: number;
    insights?: string[];
    topicsDiscussed?: string[];
  };
}

const MAX_LIST_ITEMS = 50;
const MAX_ITEM_LENGTH = 500;

function toStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .slice(0, MAX_LIST_ITEMS)
    .map((item) => item.slice(0, MAX_ITEM_LENGTH));
}

/** Validate the client body; returns null when it isn't a usable session summary. */
export function parseRecordConversationBody(
  body: unknown
): RecordConversationBody['session'] | null {
  const session = (body as { session?: unknown } | null)?.session as
    Record<string, unknown> | undefined;
  if (!session || typeof session !== 'object') return null;
  const { personaId, personaName, duration, messageCount } = session;
  if (typeof personaId !== 'string' || !personaId) return null;
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0) return null;
  if (typeof messageCount !== 'number' || !Number.isFinite(messageCount) || messageCount < 0) {
    return null;
  }
  return {
    personaId,
    personaName: typeof personaName === 'string' ? personaName : personaId,
    duration: Math.round(duration),
    messageCount: Math.round(messageCount),
    insights: toStringList(session['insights']),
    topicsDiscussed: toStringList(session['topicsDiscussed']),
  };
}

/**
 * POST /api/conversations - Record a finished conversation in the history that
 * GET /api/conversations, the relationship routes and the recall tool read.
 *
 * Writes require verified auth: the query-param / header user ID fallback that
 * reads accept would let anyone write into another user's history.
 */
export async function handleRecordConversation(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const auth = await optionalAuthAsync(req);
  if (!auth) {
    sendError(res, API_ERRORS.AUTH_REQUIRED, 401);
    return;
  }

  let session: RecordConversationBody['session'] | null;
  try {
    session = parseRecordConversationBody(await parseBody(req));
  } catch {
    session = null;
  }
  if (!session) {
    sendError(res, API_ERRORS.INVALID_REQUEST, 400);
    return;
  }

  try {
    const { getConversationHistoryService } =
      await import('../../services/stores/conversation-history.js');
    const id = await getConversationHistoryService().recordSession(auth.userId, {
      ...session,
      insights: session.insights ?? [],
      topicsDiscussed: session.topicsDiscussed ?? [],
      highlights: [],
    });
    sendJSON(res, { id }, 201);
  } catch (err) {
    log.error({ error: String(err), userId: auth.userId }, 'Failed to record conversation');
    sendError(res, API_ERRORS.CONVERSATION_SAVE_FAILED, 500);
  }
}

/**
 * Route handler for conversation endpoints
 */
export async function handleConversationsRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (pathname === '/api/conversations' && req.method === 'GET') {
    await handleGetConversations(req, res, parsedUrl);
    return true;
  }
  if (pathname === '/api/conversations' && req.method === 'POST') {
    await handleRecordConversation(req, res);
    return true;
  }
  const detailMatch = pathname.match(CONVERSATION_DETAIL_ROUTE);
  if (detailMatch && req.method === 'GET') {
    const conversationId = detailMatch[1]!;
    if (conversationId === 'threads') return false;
    if (/^__.*__$/.test(conversationId)) {
      sendError(res, 'Conversation not found', 404);
      return true;
    }
    await handleGetConversationDetail(req, res, parsedUrl, conversationId);
    return true;
  }
  return false;
}
