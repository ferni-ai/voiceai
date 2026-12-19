/**
 * Frontier Admin Route: Typed HTTP Router Default-Deny Middleware Contract Auditor.
 *
 * Mounted behind admin guard at `POST /api/finops/router-contract-audit`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  auditTypedRouterContract,
  type HttpMethod,
  type RateLimitBacking,
  type RouteAuthMode,
  type RouteContractDescriptor,
  type RouteCorsPolicy,
  type RouterContractAuditInput,
} from '../../../services/platform/typed-router-middleware-contract.js';

interface RouterAuditBody {
  routes?: unknown;
  maxAllowedBodyBytes?: number;
  requireDistributedRateLimit?: boolean;
}

const VALID_METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const VALID_AUTH = new Set<RouteAuthMode>(['admin', 'user', 'webhook-hmac', 'public']);
const VALID_CORS = new Set<RouteCorsPolicy>([
  'allowlist',
  'same-origin',
  'wildcard',
  'wildcard-credentials',
]);
const VALID_LIMITS = new Set<RateLimitBacking>(['redis', 'cloud-armor', 'memory-only', 'none']);

function parseSingleRoute(item: unknown): RouteContractDescriptor | null {
  if (typeof item !== 'object' || item === null) return null;
  const c = item as Record<string, unknown>;
  if (
    typeof c.method !== 'string' ||
    !VALID_METHODS.has(c.method as HttpMethod) ||
    typeof c.pathPattern !== 'string' ||
    typeof c.authMode !== 'string' ||
    !VALID_AUTH.has(c.authMode as RouteAuthMode) ||
    typeof c.corsPolicy !== 'string' ||
    !VALID_CORS.has(c.corsPolicy as RouteCorsPolicy) ||
    typeof c.rateLimitBacking !== 'string' ||
    !VALID_LIMITS.has(c.rateLimitBacking as RateLimitBacking) ||
    typeof c.schemaValidated !== 'boolean'
  ) {
    return null;
  }
  return {
    method: c.method as HttpMethod,
    pathPattern: c.pathPattern,
    authMode: c.authMode as RouteAuthMode,
    publicJustification:
      typeof c.publicJustification === 'string' ? c.publicJustification : undefined,
    corsPolicy: c.corsPolicy as RouteCorsPolicy,
    maxBodyBytes: typeof c.maxBodyBytes === 'number' ? c.maxBodyBytes : undefined,
    rateLimitBacking: c.rateLimitBacking as RateLimitBacking,
    schemaValidated: c.schemaValidated,
  };
}

function parseRoutes(raw: unknown): RouteContractDescriptor[] | null {
  if (!Array.isArray(raw)) return null;
  const routes: RouteContractDescriptor[] = [];
  for (const item of raw) {
    const parsed = parseSingleRoute(item);
    if (!parsed) return null;
    routes.push(parsed);
  }
  return routes;
}

export async function handleFrontierTypedRouterAuditRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<RouterAuditBody>(req);
  if (body === null || typeof body !== 'object') {
    sendError(res, 'Request body must be valid JSON', 400);
    return true;
  }

  const routes = parseRoutes(body.routes);
  if (routes === null) {
    sendError(res, 'routes must be an array of RouteContractDescriptor records', 400);
    return true;
  }

  const input: RouterContractAuditInput = {
    routes,
    maxAllowedBodyBytes: body.maxAllowedBodyBytes,
    requireDistributedRateLimit: body.requireDistributedRateLimit,
  };

  sendJSON(res, { report: auditTypedRouterContract(input) });
  return true;
}
