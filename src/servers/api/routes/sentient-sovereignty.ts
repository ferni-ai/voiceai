/**
 * Sentient Mind S5 API Routes (mounted in `better-than-human-intelligence.ts`
 * after `requireAuth` and cross-user `403` guard):
 * - GET    /api/bth/:userId/sentient/beliefs      — inspect all stored cognitive beliefs.
 * - DELETE /api/bth/:userId/sentient/beliefs      — forget one belief item or erase all.
 * - POST   /api/bth/:userId/sentient/turn-signals — score semantic turn cues + barge-in window.
 *
 * Gated behind `SENTIENT_BELIEF_SOVEREIGNTY` (default `off`, byte-identical off behavior).
 *
 * @module servers/api/routes/sentient-sovereignty
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  countRecentBargeIns,
  forgetUserBelief,
  inspectUserBeliefs,
  recordSessionBargeIn,
  scoreSemanticTurnCues,
  type ForgetTarget,
} from '../../../services/sentient-mind/belief-sovereignty.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const BELIEFS_SUBPATH = 'sentient/beliefs';
const SIGNALS_SUBPATH = 'sentient/turn-signals';
const VALID_KINDS = new Set(['playbook', 'intention', 'decisionRule', 'caution']);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseForgetTarget(body: Record<string, unknown>): ForgetTarget | null {
  if (body.scope === 'all') return { scope: 'all' };
  if (
    body.scope === 'item' &&
    typeof body.kind === 'string' &&
    VALID_KINDS.has(body.kind) &&
    typeof body.id === 'string' &&
    body.id.trim().length > 0 &&
    body.id.length <= 240
  ) {
    return {
      scope: 'item',
      kind: body.kind as 'playbook' | 'intention' | 'decisionRule' | 'caution',
      id: body.id,
    };
  }
  return null;
}

export async function handleSentientSovereigntyRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  subPath: string,
  userId: string
): Promise<boolean> {
  if (subPath !== BELIEFS_SUBPATH && subPath !== SIGNALS_SUBPATH) return false;
  if (!flagOn('SENTIENT_BELIEF_SOVEREIGNTY')) return false;

  if (subPath === BELIEFS_SUBPATH) {
    if (req.method === 'GET') {
      const beliefs = await inspectUserBeliefs(userId);
      sendJson(res, 200, { success: true, beliefs });
      return true;
    }
    if (req.method === 'DELETE') {
      const parsed = await parseJsonBodySafe<unknown>(req, res);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
        return true;
      }
      const target = parseForgetTarget(parsed as Record<string, unknown>);
      if (!target) {
        sendJson(res, 400, { error: 'Invalid forget target payload' });
        return true;
      }
      const result = await forgetUserBelief(userId, target);
      sendJson(res, 200, { success: true, ...result });
      return true;
    }
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  const rec = parsed as Record<string, unknown>;
  if (typeof rec.utterance !== 'string' || rec.utterance.length > 1000) {
    sendJson(res, 400, { error: 'Invalid utterance' });
    return true;
  }
  const priorTurnLengths = Array.isArray(rec.priorTurnLengths)
    ? rec.priorTurnLengths.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
    : [];
  const vocalValence =
    typeof rec.vocalValence === 'number' && Number.isFinite(rec.vocalValence)
      ? rec.vocalValence
      : 0;
  const sessionId = typeof rec.sessionId === 'string' ? rec.sessionId : '';
  if (rec.recordBargeIn === true && sessionId) {
    recordSessionBargeIn(userId, sessionId);
  }
  const recentBargeIns = sessionId ? countRecentBargeIns(userId, sessionId) : 0;
  const cues = scoreSemanticTurnCues(rec.utterance, priorTurnLengths, vocalValence);
  sendJson(res, 200, { success: true, cues, recentBargeIns });
  return true;
}
