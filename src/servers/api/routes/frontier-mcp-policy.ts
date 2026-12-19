/**
 * Frontier Typed MCP Tool Schema & ActionGate Policy-as-Code Verifier Route:
 * - POST /api/tools/mcp-policy-verify
 *
 * Mounted inside `handleToolsAnalyticsRoutes` AFTER CORS, rate limiting, and
 * verified admin auth (`requireAdmin`).
 */

import type { IncomingMessage, ServerResponse } from 'http';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure MCP policy verifier directly
import {
  verifyMcpToolPolicy,
  type McpRiskTier,
  type McpToolContract,
  type McpToolInvocation,
} from '../../../services/platform/mcp-policy-verifier.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const VALID_TIERS = new Set<McpRiskTier>([
  'read_only',
  'mutating_local',
  'external_side_effect',
  'financial_or_legal',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((item) => typeof item === 'string' && item.length <= 128);
}

function parseContract(raw: unknown): McpToolContract | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.name !== 'string' ||
    o.name.trim().length === 0 ||
    o.name.length > 128 ||
    typeof o.riskTier !== 'string' ||
    !VALID_TIERS.has(o.riskTier as McpRiskTier) ||
    !isStringArray(o.requiredArgs) ||
    typeof o.requiresConsent !== 'boolean' ||
    typeof o.requiresIdempotencyKey !== 'boolean'
  ) {
    return null;
  }
  const allowedEgressHosts =
    o.allowedEgressHosts === undefined
      ? undefined
      : isStringArray(o.allowedEgressHosts)
        ? o.allowedEgressHosts
        : null;
  if (allowedEgressHosts === null) return null;

  return {
    name: o.name,
    riskTier: o.riskTier as McpRiskTier,
    requiredArgs: o.requiredArgs,
    allowedEgressHosts,
    requiresConsent: o.requiresConsent,
    requiresIdempotencyKey: o.requiresIdempotencyKey,
  };
}

function parseInvocation(raw: unknown): McpToolInvocation | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.callerId !== 'string' ||
    o.callerId.trim().length === 0 ||
    o.args === null ||
    typeof o.args !== 'object' ||
    Array.isArray(o.args)
  ) {
    return null;
  }
  return {
    callerId: o.callerId,
    args: o.args as Record<string, unknown>,
    idempotencyKey: typeof o.idempotencyKey === 'string' ? o.idempotencyKey : undefined,
    consentTokenVerified:
      typeof o.consentTokenVerified === 'boolean' ? o.consentTokenVerified : undefined,
    actionGateTicketId: typeof o.actionGateTicketId === 'string' ? o.actionGateTicketId : undefined,
    targetHost: typeof o.targetHost === 'string' ? o.targetHost : undefined,
  };
}

export async function handleMcpPolicyVerifyRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  const body = parsed as Record<string, unknown>;
  const contract = parseContract(body.contract);
  const invocation = parseInvocation(body.invocation);
  if (!contract || !invocation) {
    sendJson(res, 400, { error: 'Invalid MCP contract or invocation payload' });
    return true;
  }
  sendJson(res, 200, { success: true, verdict: verifyMcpToolPolicy(contract, invocation) });
  return true;
}
