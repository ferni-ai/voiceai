/**
 * Frontier 2027 Spreading Activation & Prospective Wisdom Routes:
 * - POST /api/frontier/wisdom/spread — damped multi-hop hypergraph spreading activation
 * - POST /api/frontier/wisdom/prospective — prospective triggers + 30/90/365d decision wisdom
 *
 * Authenticated via `requireAuth` and flag-gated behind `FRONTIER_PROSPECTIVE_WISDOM`
 * (byte-identical off behavior when flag is off).
 *
 * @module servers/api/routes/frontier-wisdom
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import {
  evaluateProspectiveTriggers,
  runSpreadingActivation,
  surfaceRelevantLessons,
  synthesizeDecisionWisdom,
  type ActivationHyperedge,
  type DecisionOutcomeRecord,
  type LiveContextCue,
  type ProspectiveIntention,
  type SpreadingActivationOptions,
} from '../../../services/prospective-wisdom/index.js';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(
          typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null
        );
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

export async function handleFrontierWisdomRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (
    pathname !== '/api/frontier/wisdom/spread' &&
    pathname !== '/api/frontier/wisdom/prospective'
  ) {
    return false;
  }
  if (!flagOn('FRONTIER_PROSPECTIVE_WISDOM')) return false;

  const auth = await requireAuth(req, res);
  if (!auth) return true;

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const body = await readJsonBody(req);
  if (!body) {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  if (pathname === '/api/frontier/wisdom/spread') {
    if (
      !Array.isArray(body.hyperedges) ||
      typeof body.seedEnergies !== 'object' ||
      body.seedEnergies === null
    ) {
      sendJson(res, 400, { error: 'Missing hyperedges or seedEnergies' });
      return true;
    }
    const activated = runSpreadingActivation(
      body.hyperedges as ActivationHyperedge[],
      body.seedEnergies as Record<string, number>,
      (body.options as SpreadingActivationOptions | undefined) ?? {}
    );
    sendJson(res, 200, { success: true, activated });
    return true;
  }

  const triggered = Array.isArray(body.intentions)
    ? evaluateProspectiveTriggers(
        body.intentions as ProspectiveIntention[],
        (body.cue as LiveContextCue | undefined) ?? {}
      )
    : [];

  const lessons = Array.isArray(body.decisionRecords)
    ? synthesizeDecisionWisdom(body.decisionRecords as DecisionOutcomeRecord[])
    : [];

  const surfacedLessons =
    body.decisionQuery && typeof body.decisionQuery === 'object'
      ? surfaceRelevantLessons(
          lessons,
          body.decisionQuery as { domain: string; contextTags: string[]; limit?: number }
        )
      : [];

  sendJson(res, 200, {
    success: true,
    triggered,
    lessons,
    surfacedLessons,
  });
  return true;
}
