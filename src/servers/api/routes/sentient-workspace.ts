/**
 * Sentient Mind S2 API Routes (mounted inside `handleAmbientSurfacesRoutes` after Firebase auth):
 * - POST /api/ambient-mode/sentient/workspace-event — ingests an asynchronous life event.
 * - GET  /api/ambient-mode/sentient/narrative       — returns autobiographical chapter continuity.
 *
 * Gated behind `SENTIENT_GLOBAL_WORKSPACE` (default `off`, byte-identical off behavior).
 *
 * @module servers/api/routes/sentient-workspace
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import {
  loadAutobiographicalNarrative,
  processWorkspaceEvent,
  type WorkspaceEventInput,
  type WorkspaceEventKind,
} from '../../../services/sentient-mind/global-workspace.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const EVENT_PATH = '/api/ambient-mode/sentient/workspace-event';
const NARRATIVE_PATH = '/api/ambient-mode/sentient/narrative';

const VALID_KINDS: ReadonlySet<string> = new Set<WorkspaceEventKind>([
  'calendar_conflict',
  'wearable_stress',
  'email_urgent',
  'finance_anomaly',
  'relationship_milestone',
  'goal_shift',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseWorkspaceEvent(body: Record<string, unknown>): WorkspaceEventInput | null {
  if (typeof body.kind !== 'string' || !VALID_KINDS.has(body.kind)) return null;
  if (typeof body.summary !== 'string' || !body.summary.trim() || body.summary.length > 500) {
    return null;
  }
  if (typeof body.domain !== 'string' || !body.domain.trim() || body.domain.length > 64) {
    return null;
  }
  if (typeof body.salience !== 'number' || !Number.isFinite(body.salience)) return null;
  if (body.salience < 0 || body.salience > 1) return null;
  if (
    !Array.isArray(body.cueKeywords) ||
    body.cueKeywords.some((k) => typeof k !== 'string' || k.length > 48)
  ) {
    return null;
  }
  if (body.chapterTitle !== undefined && typeof body.chapterTitle !== 'string') return null;
  if (body.unresolvedTension !== undefined && typeof body.unresolvedTension !== 'string') {
    return null;
  }

  return {
    kind: body.kind as WorkspaceEventKind,
    summary: body.summary,
    domain: body.domain,
    salience: body.salience,
    cueKeywords: body.cueKeywords.slice(0, 6) as string[],
    ...(body.chapterTitle !== undefined ? { chapterTitle: body.chapterTitle } : {}),
    ...(body.unresolvedTension !== undefined ? { unresolvedTension: body.unresolvedTension } : {}),
  };
}

export async function handleSentientWorkspaceRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  userId: string
): Promise<boolean> {
  if (pathname !== EVENT_PATH && pathname !== NARRATIVE_PATH) return false;
  if (!flagOn('SENTIENT_GLOBAL_WORKSPACE')) return false;
  if (!userId) {
    sendJson(res, 401, { error: 'Sign in required' });
    return true;
  }

  if (pathname === NARRATIVE_PATH) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return true;
    }
    const narrative = await loadAutobiographicalNarrative(userId);
    sendJson(res, 200, { success: true, narrative });
    return true;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  // Event ingestion is an internal server/admin control plane so end-user clients cannot forge events.
  const admin = await requireAdmin(req, res);
  if (!admin) return true;

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const rec = parsed as Record<string, unknown>;
  const targetUserId =
    typeof rec.userId === 'string' && rec.userId.trim() ? rec.userId.trim() : userId;

  const event = parseWorkspaceEvent(rec);
  if (!event) {
    sendJson(res, 400, { error: 'Invalid workspace event payload' });
    return true;
  }

  const synthesis = await processWorkspaceEvent(targetUserId, event);
  sendJson(res, 200, { success: true, synthesis });
  return true;
}
