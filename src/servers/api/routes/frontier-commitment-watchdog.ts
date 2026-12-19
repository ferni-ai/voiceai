/**
 * HTTP endpoint for the Conversational Commitment & Promise Drift Watchdog.
 *
 * Route: POST /api/frontier/commitment-watchdog
 *
 * @module servers/api/routes/frontier-commitment-watchdog
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBodySafe } from '../../../utils/ddos-protection.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure commitment drift watchdog directly
import {
  auditCommitmentDrift,
  DEFAULT_COMMITMENT_WATCHDOG_POLICY,
  type CommitmentWatchdogPolicy,
  type TrackedCommitment,
} from '../../../services/platform/commitment-drift-watchdog.js';

const COMMITMENT_WATCHDOG_PATH = '/api/frontier/commitment-watchdog';
const VALID_STATUSES = new Set(['unscheduled', 'queued', 'running', 'completed', 'failed']);

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNumber(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function parseCommitment(raw: unknown): TrackedCommitment | null {
  if (!isRecord(raw)) return null;
  const commitmentId =
    typeof raw.commitmentId === 'string' && raw.commitmentId.trim()
      ? raw.commitmentId.trim()
      : null;
  const owner = raw.owner === 'assistant' || raw.owner === 'caller' ? raw.owner : null;
  const promisedAtMs = readNumber(raw, 'promisedAtMs');
  const dueAtMs = readNumber(raw, 'dueAtMs');
  const statusRaw = typeof raw.workflowStatus === 'string' ? raw.workflowStatus : '';
  const workflowAttempts = readNumber(raw, 'workflowAttempts');
  const criticality = readNumber(raw, 'criticality');

  if (
    commitmentId === null ||
    owner === null ||
    promisedAtMs === null ||
    dueAtMs === null ||
    !VALID_STATUSES.has(statusRaw) ||
    workflowAttempts === null ||
    criticality === null
  ) {
    return null;
  }

  return {
    commitmentId,
    owner,
    promisedAtMs,
    dueAtMs,
    workflowStatus: statusRaw as TrackedCommitment['workflowStatus'],
    workflowAttempts,
    callerNotifiedOfDelay: raw.callerNotifiedOfDelay === true,
    criticality,
  };
}

function parsePolicy(raw: unknown): CommitmentWatchdogPolicy {
  if (!isRecord(raw)) return DEFAULT_COMMITMENT_WATCHDOG_POLICY;
  return {
    warningElapsedRatio:
      readNumber(raw, 'warningElapsedRatio') ??
      DEFAULT_COMMITMENT_WATCHDOG_POLICY.warningElapsedRatio,
    maxWorkflowRetries:
      readNumber(raw, 'maxWorkflowRetries') ??
      DEFAULT_COMMITMENT_WATCHDOG_POLICY.maxWorkflowRetries,
    breachGraceMs:
      readNumber(raw, 'breachGraceMs') ?? DEFAULT_COMMITMENT_WATCHDOG_POLICY.breachGraceMs,
  };
}

export async function handleFrontierCommitmentWatchdogRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== COMMITMENT_WATCHDOG_PATH) return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Use POST' });
    return true;
  }
  if (!(await requireAdmin(req, res))) return true;

  const parsed = await parseBodySafe(req, res, { maxSize: 16384 });
  if (!parsed) return true;

  let body: unknown;
  try {
    body = JSON.parse(parsed.body || '{}');
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  if (!isRecord(body) || !Array.isArray(body.commitments)) {
    sendJson(res, 400, { error: 'Expected commitments array in JSON payload' });
    return true;
  }

  const commitments: TrackedCommitment[] = [];
  for (const item of body.commitments) {
    const parsedItem = parseCommitment(item);
    if (!parsedItem) {
      sendJson(res, 400, { error: 'Invalid commitment item in payload' });
      return true;
    }
    commitments.push(parsedItem);
  }

  const nowMs = readNumber(body, 'nowMs') ?? Date.now();
  const report = auditCommitmentDrift(commitments, nowMs, parsePolicy(body.policy));
  sendJson(res, 200, { report });
  return true;
}
