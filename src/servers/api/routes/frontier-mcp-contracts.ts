/**
 * Frontier MCP JSON-Schema Tool Contract Bridge HTTP Routes.
 *
 * Exposes an admin-gated inspection, JSON-Schema compilation, payload
 * validation, and ActionGate policy audit endpoint for typed tool ontologies.
 *
 * @module servers/api/routes/frontier-mcp-contracts
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { z } from 'zod';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts platform MCP contract bridge directly
import {
  auditMcpToolContracts,
  compileZodToJsonSchema,
  exportMcpToolDescriptors,
  validateToolInvocation,
  type ToolOntologyContract,
} from '../../../services/platform/mcp-tool-contract-bridge.js';

const FieldSpecSchema = z.object({
  type: z.enum(['string', 'number', 'boolean', 'enum']),
  required: z.boolean().optional(),
  description: z.string().optional(),
  enumValues: z.array(z.string()).optional(),
});

const ContractSpecSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  domain: z.string().min(1),
  capabilityTier: z.enum(['core', 'domain', 'external', 'privileged']),
  sideEffectClass: z.enum([
    'read_only',
    'idempotent_write',
    'external_side_effect',
    'irreversible_external',
  ]),
  requiresActionGate: z.boolean(),
  requiresUserConfirmation: z.boolean(),
  latencyBudgetMs: z.number(),
  idempotencyKeyField: z.string().optional(),
  fields: z.record(z.string(), FieldSpecSchema),
});

const RequestPayloadSchema = z.object({
  contracts: z.array(ContractSpecSchema).min(1).max(100),
  sampleInvocation: z
    .object({
      toolName: z.string().min(1),
      payload: z.unknown(),
    })
    .optional(),
});

function buildZodSchemaFromFields(
  fields: Record<string, z.infer<typeof FieldSpecSchema>>
): z.ZodTypeAny {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const [key, spec] of Object.entries(fields)) {
    let fieldSchema: z.ZodTypeAny;
    if (spec.type === 'number') {
      fieldSchema = z.number();
    } else if (spec.type === 'boolean') {
      fieldSchema = z.boolean();
    } else if (spec.type === 'enum' && spec.enumValues && spec.enumValues.length > 0) {
      fieldSchema = z.enum(spec.enumValues as [string, ...string[]]);
    } else {
      fieldSchema = z.string();
    }
    if (spec.description) {
      fieldSchema = fieldSchema.describe(spec.description);
    }
    shape[key] = spec.required === false ? fieldSchema.optional() : fieldSchema;
  }
  return z.object(shape);
}

export async function handleFrontierMcpContractRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/push/mcp-contracts' || req.method !== 'POST') {
    return false;
  }

  const admin = await requireAdmin(req, res);
  if (!admin) return true;

  let rawBody: unknown;
  try {
    rawBody = await parseBody<unknown>(req);
  } catch {
    sendError(res, 'Invalid JSON body', 400);
    return true;
  }

  const parsed = RequestPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    sendError(res, 'Invalid MCP contract audit payload', 400);
    return true;
  }

  const contracts: ToolOntologyContract[] = parsed.data.contracts.map((item) => ({
    name: item.name,
    description: item.description,
    domain: item.domain,
    capabilityTier: item.capabilityTier,
    sideEffectClass: item.sideEffectClass,
    requiresActionGate: item.requiresActionGate,
    requiresUserConfirmation: item.requiresUserConfirmation,
    latencyBudgetMs: item.latencyBudgetMs,
    idempotencyKeyField: item.idempotencyKeyField,
    schema: buildZodSchemaFromFields(item.fields),
  }));

  const descriptors = exportMcpToolDescriptors(contracts);
  const audit = auditMcpToolContracts(contracts);
  const sampleTarget = parsed.data.sampleInvocation
    ? contracts.find((c) => c.name === parsed.data.sampleInvocation?.toolName)
    : undefined;
  const validation = sampleTarget
    ? {
        schema: compileZodToJsonSchema(sampleTarget.schema),
        result: validateToolInvocation(sampleTarget, parsed.data.sampleInvocation?.payload),
      }
    : null;

  sendJSON(res, { ok: true, descriptors, audit, validation });
  return true;
}
