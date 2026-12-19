/**
 * Frontier Admin Route: Durable Multi-Step Follow-Through Workflow Planner.
 *
 * Mounted behind `requireAdmin` at `POST /api/automation/workflow-plan`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  planDurableWorkflow,
  type DurableWorkflowInput,
  type WorkflowStepSpec,
} from '../../../services/platform/durable-workflow-planner.js';

interface DurableWorkflowBody {
  workflowId?: string;
  runId?: string;
  steps?: unknown;
  completedStepIds?: unknown;
  failedStepId?: string;
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function parseSteps(raw: unknown): WorkflowStepSpec[] | null {
  if (!Array.isArray(raw)) return null;
  const out: WorkflowStepSpec[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null;
    const c = item as Record<string, unknown>;
    if (
      typeof c.stepId !== 'string' ||
      typeof c.actionType !== 'string' ||
      !isStringArray(c.dependsOn) ||
      typeof c.maxRetries !== 'number' ||
      typeof c.timeoutMs !== 'number'
    ) {
      return null;
    }
    out.push({
      stepId: c.stepId,
      actionType: c.actionType,
      dependsOn: c.dependsOn,
      maxRetries: c.maxRetries,
      timeoutMs: c.timeoutMs,
      compensationAction:
        typeof c.compensationAction === 'string' ? c.compensationAction : undefined,
    });
  }
  return out;
}

export async function handleFrontierDurableWorkflowRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<DurableWorkflowBody>(req);
  if (body === null || typeof body !== 'object') {
    sendError(res, 'Request body must be valid JSON', 400);
    return true;
  }

  const steps = parseSteps(body.steps);
  if (
    typeof body.workflowId !== 'string' ||
    body.workflowId.trim() === '' ||
    typeof body.runId !== 'string' ||
    body.runId.trim() === '' ||
    steps === null
  ) {
    sendError(res, 'workflowId, runId, and valid steps array are required', 400);
    return true;
  }

  const input: DurableWorkflowInput = {
    workflowId: body.workflowId.trim(),
    runId: body.runId.trim(),
    steps,
    completedStepIds: isStringArray(body.completedStepIds) ? body.completedStepIds : undefined,
    failedStepId: typeof body.failedStepId === 'string' ? body.failedStepId : undefined,
  };

  sendJSON(res, { plan: planDurableWorkflow(input) });
  return true;
}
