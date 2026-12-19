/**
 * HTTP endpoint for the Closed-Loop Behavioral Outcome & Intervention Attribution Engine.
 *
 * Route: POST /api/frontier/outcome-attribution
 *
 * @module servers/api/routes/frontier-outcome-attribution
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBodySafe } from '../../../utils/ddos-protection.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure outcome attribution engine directly
import {
  attributeBehavioralOutcomes,
  DEFAULT_OUTCOME_ATTRIBUTION_CONFIG,
  type BehavioralOutcomeEvent,
  type InterventionChannel,
  type InterventionEvent,
  type OutcomeAttributionConfig,
} from '../../../services/platform/outcome-attribution-engine.js';

const OUTCOME_ATTRIBUTION_PATH = '/api/frontier/outcome-attribution';

const VALID_CHANNELS = new Set<InterventionChannel>([
  'voice_checkin',
  'sms_nudge',
  'push_prompt',
  'in_call_prompt',
]);

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseInterventions(raw: unknown): InterventionEvent[] | null {
  if (!Array.isArray(raw)) return null;
  const result: InterventionEvent[] = [];
  for (const item of raw) {
    if (!isRecord(item)) return null;
    const { id, category, channel, deliveredAtMs, costWeight } = item;
    if (
      typeof id !== 'string' ||
      typeof category !== 'string' ||
      typeof channel !== 'string' ||
      !VALID_CHANNELS.has(channel as InterventionChannel) ||
      typeof deliveredAtMs !== 'number' ||
      !Number.isFinite(deliveredAtMs)
    ) {
      return null;
    }
    result.push({
      id,
      category,
      channel: channel as InterventionChannel,
      deliveredAtMs,
      costWeight:
        typeof costWeight === 'number' && Number.isFinite(costWeight) ? costWeight : undefined,
    });
  }
  return result;
}

function parseOutcomes(raw: unknown): BehavioralOutcomeEvent[] | null {
  if (!Array.isArray(raw)) return null;
  const result: BehavioralOutcomeEvent[] = [];
  for (const item of raw) {
    if (!isRecord(item)) return null;
    const { id, category, observedAtMs, completed, upliftScore } = item;
    if (
      typeof id !== 'string' ||
      typeof category !== 'string' ||
      typeof observedAtMs !== 'number' ||
      !Number.isFinite(observedAtMs) ||
      typeof completed !== 'boolean' ||
      typeof upliftScore !== 'number' ||
      !Number.isFinite(upliftScore)
    ) {
      return null;
    }
    result.push({ id, category, observedAtMs, completed, upliftScore });
  }
  return result;
}

function readNum(obj: Record<string, unknown>, key: string, fallback: number): number {
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function parseConfig(raw: unknown): OutcomeAttributionConfig {
  if (!isRecord(raw)) return DEFAULT_OUTCOME_ATTRIBUTION_CONFIG;
  return {
    windowMs: readNum(raw, 'windowMs', DEFAULT_OUTCOME_ATTRIBUTION_CONFIG.windowMs),
    halfLifeMs: readNum(raw, 'halfLifeMs', DEFAULT_OUTCOME_ATTRIBUTION_CONFIG.halfLifeMs),
    minSampleCount: readNum(
      raw,
      'minSampleCount',
      DEFAULT_OUTCOME_ATTRIBUTION_CONFIG.minSampleCount
    ),
    suppressBelowUplift: readNum(
      raw,
      'suppressBelowUplift',
      DEFAULT_OUTCOME_ATTRIBUTION_CONFIG.suppressBelowUplift
    ),
    promoteAboveUplift: readNum(
      raw,
      'promoteAboveUplift',
      DEFAULT_OUTCOME_ATTRIBUTION_CONFIG.promoteAboveUplift
    ),
  };
}

export async function handleFrontierOutcomeAttributionRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== OUTCOME_ATTRIBUTION_PATH) return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Use POST' });
    return true;
  }
  if (!(await requireAdmin(req, res))) return true;

  const parsed = await parseBodySafe(req, res, { maxSize: 32768 });
  if (!parsed) return true;

  let body: unknown;
  try {
    body = JSON.parse(parsed.body || '{}');
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  if (!isRecord(body)) {
    sendJson(res, 400, { error: 'Expected JSON object payload' });
    return true;
  }

  const interventions = parseInterventions(body.interventions);
  const outcomes = parseOutcomes(body.outcomes);
  if (!interventions || !outcomes) {
    sendJson(res, 400, { error: 'Missing valid interventions and outcomes arrays' });
    return true;
  }

  const report = attributeBehavioralOutcomes(interventions, outcomes, parseConfig(body.config));
  sendJson(res, 200, { report });
  return true;
}
