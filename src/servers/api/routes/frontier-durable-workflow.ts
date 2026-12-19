/**
 * Frontier Durable Errand Workflow Route:
 * - POST /api/admin/frontier/durable-workflow
 *
 * Mounted inside `handleAdminRoutes` AFTER verified admin auth (`requireAdmin`).
 * Bounded via `parseJsonBodySafe`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts pure durable workflow planner directly
import {
  applyStepOutcome,
  planDurableWorkflowStep,
  type WorkflowExecutionInput,
  type WorkflowStepSpec,
  type WorkflowStepState,
  type WorkflowStepStatus,
} from '../../../services/platform/durable-errand-workflow.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const VALID_STATUSES = new Set<WorkflowStepStatus>([
  'pending',
  'running',
  'completed',
  'failed',
  'compensated',
  'dead_lettered',
]);

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isNonEmptyStr(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= 128;
}

function parseSpec(raw: unknown): WorkflowStepSpec | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (
    !isNonEmptyStr(o.id) ||
    !isNonEmptyStr(o.action) ||
    !isNonEmptyStr(o.idempotencyKey) ||
    !isFiniteNum(o.maxAttempts) ||
    !isFiniteNum(o.baseBackoffMs) ||
    !Array.isArray(o.dependsOn)
  ) {
    return null;
  }
  const dependsOn: string[] = [];
  for (const dep of o.dependsOn) {
    if (!isNonEmptyStr(dep)) return null;
    dependsOn.push(dep);
  }
  const compensationAction =
    o.compensationAction === undefined
      ? undefined
      : isNonEmptyStr(o.compensationAction)
        ? o.compensationAction
        : null;
  if (compensationAction === null) return null;

  return {
    id: o.id,
    action: o.action,
    dependsOn,
    maxAttempts: o.maxAttempts,
    baseBackoffMs: o.baseBackoffMs,
    compensationAction,
    idempotencyKey: o.idempotencyKey,
  };
}

function parseState(raw: unknown): WorkflowStepState | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (
    !isNonEmptyStr(o.id) ||
    typeof o.status !== 'string' ||
    !VALID_STATUSES.has(o.status as WorkflowStepStatus) ||
    !isFiniteNum(o.attempts)
  ) {
    return null;
  }
  return {
    id: o.id,
    status: o.status as WorkflowStepStatus,
    attempts: o.attempts,
    leaseOwner: typeof o.leaseOwner === 'string' ? o.leaseOwner : undefined,
    leaseExpiresAtMs: isFiniteNum(o.leaseExpiresAtMs) ? o.leaseExpiresAtMs : undefined,
    nextRetryAtMs: isFiniteNum(o.nextRetryAtMs) ? o.nextRetryAtMs : undefined,
    lastError: typeof o.lastError === 'string' ? o.lastError : undefined,
    completedAtMs: isFiniteNum(o.completedAtMs) ? o.completedAtMs : undefined,
  };
}

function parsePayload(body: Record<string, unknown>): WorkflowExecutionInput | null {
  if (
    !isNonEmptyStr(body.workflowId) ||
    !isNonEmptyStr(body.workerId) ||
    !Array.isArray(body.specs) ||
    body.specs.length > 64
  ) {
    return null;
  }
  const specs: WorkflowStepSpec[] = [];
  for (const item of body.specs) {
    const parsed = parseSpec(item);
    if (!parsed) return null;
    specs.push(parsed);
  }
  const rawStates = Array.isArray(body.states) ? body.states : [];
  const states: WorkflowStepState[] = [];
  for (const item of rawStates) {
    const parsed = parseState(item);
    if (!parsed) return null;
    states.push(parsed);
  }
  return {
    workflowId: body.workflowId,
    workerId: body.workerId,
    nowMs: isFiniteNum(body.nowMs) ? body.nowMs : Date.now(),
    leaseTtlMs: isFiniteNum(body.leaseTtlMs) ? body.leaseTtlMs : undefined,
    specs,
    states,
  };
}

export async function handleFrontierDurableWorkflowRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return;
  }
  const body = parsed as Record<string, unknown>;
  const input = parsePayload(body);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid durable workflow payload' });
    return;
  }
  const outcomeRaw = body.applyOutcome;
  if (outcomeRaw !== null && typeof outcomeRaw === 'object' && !Array.isArray(outcomeRaw)) {
    const o = outcomeRaw as Record<string, unknown>;
    const stepId = typeof o.stepId === 'string' ? o.stepId : '';
    const spec = input.specs.find((s) => s.id === stepId);
    const state = input.states.find((s) => s.id === stepId);
    if (spec && state && typeof o.ok === 'boolean') {
      const updatedState = applyStepOutcome(state, spec, {
        ok: o.ok,
        nowMs: input.nowMs,
        error: typeof o.error === 'string' ? o.error : undefined,
        leaseOwner: typeof o.leaseOwner === 'string' ? o.leaseOwner : undefined,
      });
      const mergedStates = input.states.map((s) => (s.id === stepId ? updatedState : s));
      sendJson(res, 200, {
        success: true,
        updatedState,
        plan: planDurableWorkflowStep({ ...input, states: mergedStates }),
      });
      return;
    }
  }
  sendJson(res, 200, { success: true, plan: planDurableWorkflowStep(input) });
}
