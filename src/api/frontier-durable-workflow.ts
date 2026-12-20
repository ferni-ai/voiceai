/**
 * Frontier Durable Errand Workflow Verification Endpoint
 *
 * Mounted on POST /api/concierge/workflow-verify inside concierge-routes.ts.
 *
 * @module api/frontier-durable-workflow
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  verifyDurableErrandWorkflow,
  type ErrandStepInput,
  type ErrandWorkflowSpec,
  type WorkflowEngine,
} from '../diagnostics/durable-errand-workflow-verifier.js';
import { sendError, sendJSON } from './helpers.js';

const MAX_BODY_BYTES = 32_768;
const VALID_ENGINES = new Set<WorkflowEngine>([
  'cloud_workflows',
  'temporal',
  'cron_firestore',
  'in_memory',
]);

async function readBoundedJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body exceeds 32KB limit'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw.length > 0 ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });

    req.on('error', () => reject(new Error('Failed to read request body')));
  });
}

function optString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function optNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function parseErrandStep(item: unknown): ErrandStepInput | null {
  if (item === null || typeof item !== 'object') return null;
  const step = item as Record<string, unknown>;
  if (typeof step.id !== 'string' || typeof step.kind !== 'string') return null;

  return {
    id: step.id,
    kind: step.kind as ErrandStepInput['kind'],
    dependsOn: Array.isArray(step.dependsOn)
      ? step.dependsOn.filter((d): d is string => typeof d === 'string')
      : undefined,
    idempotencyKey: optString(step.idempotencyKey),
    maxRetries: optNumber(step.maxRetries),
    backoffStrategy: optString(step.backoffStrategy) as ErrandStepInput['backoffStrategy'],
    timeoutSeconds: optNumber(step.timeoutSeconds),
    compensationStepId: optString(step.compensationStepId),
    deadLetterTarget: optString(step.deadLetterTarget),
  };
}

function parseWorkflowSpec(body: unknown): ErrandWorkflowSpec | null {
  if (body === null || typeof body !== 'object') return null;
  const obj = body as Record<string, unknown>;
  if (typeof obj.workflowId !== 'string' || obj.workflowId.trim().length === 0) return null;
  if (typeof obj.executionEngine !== 'string') return null;
  if (!VALID_ENGINES.has(obj.executionEngine as WorkflowEngine)) return null;
  if (!Array.isArray(obj.steps)) return null;

  const steps: ErrandStepInput[] = [];
  for (const item of obj.steps) {
    const parsed = parseErrandStep(item);
    if (!parsed) return null;
    steps.push(parsed);
  }

  return {
    workflowId: obj.workflowId.trim(),
    executionEngine: obj.executionEngine as WorkflowEngine,
    steps,
    globalTimeoutSeconds: optNumber(obj.globalTimeoutSeconds),
  };
}

export async function handleDurableWorkflowVerify(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  try {
    const body = await readBoundedJson(req);
    const spec = parseWorkflowSpec(body);
    if (!spec) {
      sendError(
        res,
        'Invalid workflow spec: require workflowId, executionEngine, and steps[]',
        400
      );
      return true;
    }

    const report = verifyDurableErrandWorkflow(spec);
    sendJSON(res, report, 200);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid request payload';
    sendError(res, message, 400);
    return true;
  }
}
