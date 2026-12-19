/**
 * Frontier Prefix-Stable KV-Cache Prompt Compiler Route:
 * - POST /api/agents/kv-cache-prompt — compiles static persona prefix +
 *   session-stable profile + compact per-turn delta and returns prefix stability
 *   telemetry.
 *
 * Mounted inside `handleAgentRoutes`, authenticated via `requireAuth`,
 * bounded via `parseJsonBodySafe`, and gated behind `FRONTIER_COGNITIVE_LOOP`.
 *
 * @module servers/api/routes/frontier-kv-cache-prompt
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import {
  compilePrefixStablePrompt,
  getKvCacheStabilityTracker,
  type KvCachePromptInput,
} from '../../../services/performance/kv-cache-prompt-compiler.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseProfileFacts(raw: unknown): Record<string, string> | null {
  if (raw === undefined) return {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== 'string') return null;
    out[k.slice(0, 64)] = v.slice(0, 256);
  }
  return out;
}

function parsePromptInput(body: Record<string, unknown>): KvCachePromptInput | null {
  if (
    typeof body.sessionId !== 'string' ||
    typeof body.personaVersion !== 'string' ||
    typeof body.staticPersonaPrompt !== 'string' ||
    typeof body.turnDelta !== 'string'
  ) {
    return null;
  }
  const facts = parseProfileFacts(body.sessionProfileFacts);
  if (!facts) return null;
  let toolSchemaSignatures: string[] | undefined;
  if (body.toolSchemaSignatures !== undefined) {
    if (
      !Array.isArray(body.toolSchemaSignatures) ||
      !body.toolSchemaSignatures.every((t): t is string => typeof t === 'string')
    ) {
      return null;
    }
    toolSchemaSignatures = body.toolSchemaSignatures.slice(0, 64);
  }
  return {
    sessionId: body.sessionId.slice(0, 64),
    personaVersion: body.personaVersion.slice(0, 64),
    staticPersonaPrompt: body.staticPersonaPrompt,
    sessionProfileFacts: facts,
    turnDelta: body.turnDelta,
    ...(toolSchemaSignatures ? { toolSchemaSignatures } : {}),
  };
}

export async function handleFrontierKvCachePromptRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/agents/kv-cache-prompt') return false;
  if (!flagOn('FRONTIER_COGNITIVE_LOOP')) return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }
  const auth = await requireAuth(req, res);
  if (!auth) return true;

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const input = parsePromptInput(parsed as Record<string, unknown>);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid kv-cache prompt compiler payload' });
    return true;
  }

  const compiled = compilePrefixStablePrompt(input);
  const stats = getKvCacheStabilityTracker().record(`${auth.userId}:${input.sessionId}`, compiled);
  sendJson(res, 200, { success: true, compiled, stats });
  return true;
}
