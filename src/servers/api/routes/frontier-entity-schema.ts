/**
 * Frontier Entity-Grounded Constrained Tool Schema HTTP Route.
 *
 * Exposes `POST /api/frontier/entity-constrained-schema` (admin-gated) to compile
 * a tool blueprint against live caller entities and optionally verify a candidate
 * invocation payload against the active entity ontology.
 *
 * @module servers/api/routes/frontier-entity-schema
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { z } from 'zod';
import { requireAdmin } from '../../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- L5 route mounts platform entity schema compiler directly
import {
  compileEntityConstrainedSchema,
  verifyEntityGroundedPayload,
  type ConstrainedToolBlueprint,
  type VerifiedOntologyEntity,
} from '../../../services/platform/entity-constrained-schema.js';

const EntityKindSchema = z.enum([
  'contact',
  'calendar_event',
  'financial_account',
  'location',
  'commitment',
]);

const RequestSchema = z.object({
  blueprint: z.object({
    toolName: z.string().min(1),
    description: z.string().min(1),
    entityFields: z.array(
      z.object({
        fieldName: z.string().min(1),
        entityKind: EntityKindSchema,
        required: z.boolean(),
        description: z.string().optional(),
      })
    ),
    plainFields: z.array(
      z.object({
        fieldName: z.string().min(1),
        type: z.enum(['string', 'number', 'boolean']),
        required: z.boolean(),
        description: z.string().optional(),
      })
    ),
  }),
  liveEntities: z
    .array(
      z.object({
        id: z.string().min(1),
        kind: EntityKindSchema,
        displayLabel: z.string().min(1),
        active: z.boolean(),
      })
    )
    .max(500),
  candidatePayload: z.record(z.string(), z.unknown()).optional(),
});

export async function handleFrontierEntitySchemaRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/frontier/entity-constrained-schema' || req.method !== 'POST') {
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

  const parsed = RequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    sendError(res, 'Invalid entity-constrained schema payload', 400);
    return true;
  }

  const blueprint = parsed.data.blueprint as ConstrainedToolBlueprint;
  const liveEntities = parsed.data.liveEntities as readonly VerifiedOntologyEntity[];
  const compiled = compileEntityConstrainedSchema(blueprint, liveEntities);
  const verification = parsed.data.candidatePayload
    ? verifyEntityGroundedPayload(blueprint, liveEntities, parsed.data.candidatePayload)
    : null;

  sendJSON(res, { ok: true, compiled, verification });
  return true;
}
