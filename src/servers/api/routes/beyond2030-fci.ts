/**
 * Beyond-2030 B2 API Route (mounted in `frontier-mccl.ts` behind BTH auth):
 * - POST /api/bth/:userId/fci-confounder
 *
 * Bounded via `parseJsonBodySafe` and flag-gated behind `BEYOND2030_FCI_CONFOUNDER`.
 * @module servers/api/routes/beyond2030-fci
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  discoverConfoundedPag,
  type FciDiscoveryInput,
} from '../../../services/beyond-2030/fci-confounder-discovery.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const SUBPATH = 'fci-confounder';
const SAFE_VAR_RE = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function parseInput(body: Record<string, unknown>): FciDiscoveryInput | null {
  if (
    !Array.isArray(body.variables) ||
    body.variables.length < 3 ||
    body.variables.length > 8 ||
    !body.variables.every((v): v is string => typeof v === 'string' && SAFE_VAR_RE.test(v)) ||
    new Set(body.variables).size !== body.variables.length
  ) {
    return null;
  }
  if (
    !Array.isArray(body.observations) ||
    body.observations.length < 20 ||
    body.observations.length > 365
  ) {
    return null;
  }
  const observations: Array<Record<string, number>> = [];
  for (const row of body.observations) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return null;
    const rec = row as Record<string, unknown>;
    const clean: Record<string, number> = {};
    for (const v of body.variables) {
      if (!isNum(rec[v])) return null;
      clean[v] = rec[v];
    }
    observations.push(clean);
  }
  if (body.alphaZ !== undefined && !isNum(body.alphaZ)) return null;
  return {
    variables: body.variables,
    observations,
    ...(body.alphaZ !== undefined ? { alphaZ: body.alphaZ } : {}),
  };
}

export async function handleBeyond2030FciRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  subPath: string
): Promise<boolean> {
  if (subPath !== SUBPATH) return false;
  if (!flagOn('BEYOND2030_FCI_CONFOUNDER')) return false;

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const input = parseInput(parsed as Record<string, unknown>);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid FCI discovery payload' });
    return true;
  }

  sendJson(res, 200, { success: true, report: discoverConfoundedPag(input) });
  return true;
}
