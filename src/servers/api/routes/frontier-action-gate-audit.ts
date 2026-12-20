/**
 * Frontier ActionGate Policy-as-Code Audit Route:
 * - POST /api/landing/optimization/action-gate-audit — audits outbound action
 *   proposals against ActionGate routing, consent, quiet hours, and budgets.
 *
 * Mounted inside `handleLandingOptimizationRoutes` AFTER admin authorization.
 *
 * @module servers/api/routes/frontier-action-gate-audit
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  auditActionGatePolicies,
  type ActionGatePolicyConfig,
  type OutboundActionProposal,
  type OutboundChannel,
} from '../../../services/platform/action-gate-policy-auditor.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const VALID_CHANNELS = new Set<OutboundChannel>(['sms', 'email', 'voice_call', 'push', 'webhook']);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasValidProposalFields(rec: Record<string, unknown>): boolean {
  return (
    typeof rec.actionId === 'string' &&
    typeof rec.channel === 'string' &&
    VALID_CHANNELS.has(rec.channel as OutboundChannel) &&
    typeof rec.routedViaActionGate === 'boolean' &&
    typeof rec.recipientVerified === 'boolean' &&
    typeof rec.hasExplicitConsent === 'boolean' &&
    isFiniteNumber(rec.localHour) &&
    isFiniteNumber(rec.hourlySentCount) &&
    isFiniteNumber(rec.dailySentCount)
  );
}

function parseProposal(raw: unknown): OutboundActionProposal | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (!hasValidProposalFields(rec)) return null;

  return {
    actionId: rec.actionId as string,
    channel: rec.channel as OutboundChannel,
    routedViaActionGate: rec.routedViaActionGate as boolean,
    recipientVerified: rec.recipientVerified as boolean,
    hasExplicitConsent: rec.hasExplicitConsent as boolean,
    idempotencyKey: typeof rec.idempotencyKey === 'string' ? rec.idempotencyKey : undefined,
    localHour: rec.localHour as number,
    urgent: typeof rec.urgent === 'boolean' ? rec.urgent : undefined,
    hourlySentCount: rec.hourlySentCount as number,
    dailySentCount: rec.dailySentCount as number,
    dryRun: typeof rec.dryRun === 'boolean' ? rec.dryRun : undefined,
  };
}

function parsePolicy(raw: unknown): Partial<ActionGatePolicyConfig> | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  return {
    quietHoursStart: isFiniteNumber(rec.quietHoursStart) ? rec.quietHoursStart : undefined,
    quietHoursEnd: isFiniteNumber(rec.quietHoursEnd) ? rec.quietHoursEnd : undefined,
    requireIdempotencyKey:
      typeof rec.requireIdempotencyKey === 'boolean' ? rec.requireIdempotencyKey : undefined,
    blockBypassAttempts:
      typeof rec.blockBypassAttempts === 'boolean' ? rec.blockBypassAttempts : undefined,
  };
}

export async function handleFrontierActionGateAuditRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/landing/optimization/action-gate-audit') return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const body = parsed as Record<string, unknown>;
  if (!Array.isArray(body.proposals) || body.proposals.length > 200) {
    sendJson(res, 400, { error: 'proposals must be an array of at most 200 entries' });
    return true;
  }

  const proposals: OutboundActionProposal[] = [];
  for (const rawProposal of body.proposals) {
    const proposal = parseProposal(rawProposal);
    if (proposal === null) {
      sendJson(res, 400, { error: 'Invalid proposal entry in proposals array' });
      return true;
    }
    proposals.push(proposal);
  }

  const report = auditActionGatePolicies({
    proposals,
    policy: parsePolicy(body.policy),
  });
  sendJson(res, 200, { success: true, report });
  return true;
}
