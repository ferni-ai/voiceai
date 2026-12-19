/**
 * HTTP endpoint for the Semantic Turn-Taking & Interruption Recovery Arbiter.
 *
 * Route: POST /auth/frontier/turn-taking-arbiter
 *
 * @module servers/api/routes/frontier-turn-taking-arbiter
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBodySafe } from '../../../utils/ddos-protection.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure turn-taking arbiter directly
import {
  DEFAULT_TURN_TAKING_POLICY,
  evaluateTurnTakingDecision,
  type TurnTakingPolicy,
  type TurnTakingSignalSnapshot,
} from '../../../services/platform/turn-taking-arbiter.js';

const TURN_TAKING_PATH = '/auth/frontier/turn-taking-arbiter';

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

function parseSnapshot(body: Record<string, unknown>): TurnTakingSignalSnapshot | null {
  const callId = typeof body.callId === 'string' && body.callId.trim() ? body.callId.trim() : null;
  const bargeInDurationMs = readNumber(body, 'bargeInDurationMs');
  const semanticCompletionConfidence = readNumber(body, 'semanticCompletionConfidence');
  const backchannelProbability = readNumber(body, 'backchannelProbability');
  const assistantTtsProgressRatio = readNumber(body, 'assistantTtsProgressRatio');
  const assistantWordsRemainingInClause = readNumber(body, 'assistantWordsRemainingInClause');
  const callerUrgencyScore = readNumber(body, 'callerUrgencyScore');

  if (
    callId === null ||
    bargeInDurationMs === null ||
    semanticCompletionConfidence === null ||
    backchannelProbability === null ||
    assistantTtsProgressRatio === null ||
    assistantWordsRemainingInClause === null ||
    callerUrgencyScore === null
  ) {
    return null;
  }

  return {
    callId,
    bargeInDurationMs,
    semanticCompletionConfidence,
    backchannelProbability,
    assistantTtsProgressRatio,
    assistantWordsRemainingInClause,
    callerUrgencyScore,
    isEchoSuspected: body.isEchoSuspected === true,
    consecutiveFalseInterrupts: readNumber(body, 'consecutiveFalseInterrupts') ?? 0,
  };
}

function parsePolicy(raw: unknown): TurnTakingPolicy {
  if (!isRecord(raw)) return DEFAULT_TURN_TAKING_POLICY;
  return {
    urgentOverrideScore:
      readNumber(raw, 'urgentOverrideScore') ?? DEFAULT_TURN_TAKING_POLICY.urgentOverrideScore,
    backchannelConfidenceThreshold:
      readNumber(raw, 'backchannelConfidenceThreshold') ??
      DEFAULT_TURN_TAKING_POLICY.backchannelConfidenceThreshold,
    maxBackchannelDurationMs:
      readNumber(raw, 'maxBackchannelDurationMs') ??
      DEFAULT_TURN_TAKING_POLICY.maxBackchannelDurationMs,
    softInterruptDurationMs:
      readNumber(raw, 'softInterruptDurationMs') ??
      DEFAULT_TURN_TAKING_POLICY.softInterruptDurationMs,
    hardYieldDurationMs:
      readNumber(raw, 'hardYieldDurationMs') ?? DEFAULT_TURN_TAKING_POLICY.hardYieldDurationMs,
    maxFinishClauseWords:
      readNumber(raw, 'maxFinishClauseWords') ?? DEFAULT_TURN_TAKING_POLICY.maxFinishClauseWords,
    finishClauseMinProgress:
      readNumber(raw, 'finishClauseMinProgress') ??
      DEFAULT_TURN_TAKING_POLICY.finishClauseMinProgress,
    semanticCompleteThreshold:
      readNumber(raw, 'semanticCompleteThreshold') ??
      DEFAULT_TURN_TAKING_POLICY.semanticCompleteThreshold,
    resumeBookmarkMaxProgress:
      readNumber(raw, 'resumeBookmarkMaxProgress') ??
      DEFAULT_TURN_TAKING_POLICY.resumeBookmarkMaxProgress,
  };
}

export async function handleFrontierTurnTakingRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== TURN_TAKING_PATH) return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Use POST' });
    return true;
  }
  if (!(await requireAdmin(req, res))) return true;

  const parsed = await parseBodySafe(req, res, { maxSize: 8192 });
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

  const snapshot = parseSnapshot(body);
  if (!snapshot) {
    sendJson(res, 400, { error: 'Missing required numeric turn-taking signal fields' });
    return true;
  }

  const directive = evaluateTurnTakingDecision(snapshot, parsePolicy(body.policy));
  sendJson(res, 200, { directive });
  return true;
}
