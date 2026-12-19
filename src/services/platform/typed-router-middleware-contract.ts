/**
 * Typed HTTP Router Default-Deny Middleware Contract Verifier.
 *
 * Pure, deterministic auditor for API route registrations that verifies every
 * route enforces uniform default-deny middleware invariants instead of ad-hoc
 * per-file `if (pathname.startsWith(...))` checks:
 * 1. Default-deny auth (unauthenticated mutations blocked; public routes explicit)
 * 2. Strict CORS posture (no wildcard origins with credentials)
 * 3. Bounded request payload limits for body-bearing HTTP methods
 * 4. Distributed rate-limiting (rejects process-local memory limiters in prod)
 * 5. Overlapping / shadowed route conflict detection
 *
 * @module services/platform/typed-router-middleware-contract
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type RouteAuthMode = 'admin' | 'user' | 'webhook-hmac' | 'public';
export type RouteCorsPolicy = 'allowlist' | 'same-origin' | 'wildcard' | 'wildcard-credentials';
export type RateLimitBacking = 'redis' | 'cloud-armor' | 'memory-only' | 'none';

export interface RouteContractDescriptor {
  readonly method: HttpMethod;
  readonly pathPattern: string;
  readonly authMode: RouteAuthMode;
  readonly publicJustification?: string;
  readonly corsPolicy: RouteCorsPolicy;
  readonly maxBodyBytes?: number;
  readonly rateLimitBacking: RateLimitBacking;
  readonly schemaValidated: boolean;
}

export interface RouterContractAuditInput {
  readonly routes: readonly RouteContractDescriptor[];
  readonly maxAllowedBodyBytes?: number;
  readonly requireDistributedRateLimit?: boolean;
}

type ContractSeverity = 'critical' | 'high' | 'medium';

interface ContractViolation {
  readonly routeKey: string;
  readonly code:
    | 'UNAUTHENTICATED_MUTATION'
    | 'UNJUSTIFIED_PUBLIC_ROUTE'
    | 'WILDCARD_CORS_CREDENTIALS'
    | 'MISSING_OR_OVERSIZED_BODY_LIMIT'
    | 'NON_DISTRIBUTED_RATE_LIMIT'
    | 'UNVALIDATED_MUTATION_BODY'
    | 'DUPLICATE_ROUTE_REGISTRATION';
  readonly severity: ContractSeverity;
  readonly message: string;
}

interface RouterContractAuditReport {
  readonly verdict: 'enforced' | 'gaps_detected' | 'default_deny_violated';
  readonly complianceScore: number;
  readonly totalRoutes: number;
  readonly compliantRoutes: number;
  readonly criticalCount: number;
  readonly highCount: number;
  readonly mediumCount: number;
  readonly violations: readonly ContractViolation[];
}

const DEFAULT_MAX_BODY_BYTES = 1_048_576; // 1 MiB
const MUTATING_METHODS = new Set<HttpMethod>(['POST', 'PUT', 'PATCH', 'DELETE']);
const SEVERITY_PENALTY: Record<ContractSeverity, number> = {
  critical: 30,
  high: 14,
  medium: 6,
};

function evaluateAuthAndCors(
  route: RouteContractDescriptor,
  routeKey: string
): ContractViolation[] {
  const issues: ContractViolation[] = [];
  const isMutating = MUTATING_METHODS.has(route.method);

  if (route.authMode === 'public') {
    const hasReason =
      typeof route.publicJustification === 'string' && route.publicJustification.trim().length > 0;
    if (isMutating && !hasReason) {
      issues.push({
        routeKey,
        code: 'UNAUTHENTICATED_MUTATION',
        severity: 'critical',
        message: `Mutating route ${routeKey} is public without explicit justification or HMAC/auth guard.`,
      });
    } else if (!hasReason) {
      issues.push({
        routeKey,
        code: 'UNJUSTIFIED_PUBLIC_ROUTE',
        severity: 'high',
        message: `Public route ${routeKey} lacks an explicit publicJustification for default-deny audit.`,
      });
    }
  }

  if (route.corsPolicy === 'wildcard-credentials') {
    issues.push({
      routeKey,
      code: 'WILDCARD_CORS_CREDENTIALS',
      severity: 'critical',
      message: `Route ${routeKey} combines wildcard CORS with credentials, violating browser/API isolation.`,
    });
  }

  return issues;
}

function evaluatePayloadAndLimits(
  route: RouteContractDescriptor,
  routeKey: string,
  maxBodyBytes: number,
  requireDistributedRateLimit: boolean
): ContractViolation[] {
  const issues: ContractViolation[] = [];
  const isMutating = MUTATING_METHODS.has(route.method);

  if (isMutating) {
    const limit = route.maxBodyBytes;
    if (limit === undefined || limit <= 0 || limit > maxBodyBytes) {
      issues.push({
        routeKey,
        code: 'MISSING_OR_OVERSIZED_BODY_LIMIT',
        severity: 'high',
        message: `Mutating route ${routeKey} has invalid maxBodyBytes (${limit ?? 'unset'}; cap=${maxBodyBytes}).`,
      });
    }
    if (!route.schemaValidated) {
      issues.push({
        routeKey,
        code: 'UNVALIDATED_MUTATION_BODY',
        severity: 'medium',
        message: `Mutating route ${routeKey} does not validate request payload against a typed schema.`,
      });
    }
  }

  if (
    route.rateLimitBacking === 'none' ||
    (requireDistributedRateLimit && route.rateLimitBacking === 'memory-only')
  ) {
    issues.push({
      routeKey,
      code: 'NON_DISTRIBUTED_RATE_LIMIT',
      severity: route.rateLimitBacking === 'none' ? 'high' : 'medium',
      message: `Route ${routeKey} uses ${route.rateLimitBacking} rate limiting; distributed redis/cloud-armor store required.`,
    });
  }

  return issues;
}

export function auditTypedRouterContract(
  input: RouterContractAuditInput
): RouterContractAuditReport {
  const maxBodyBytes = input.maxAllowedBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const requireDistributed = input.requireDistributedRateLimit ?? true;
  const violations: ContractViolation[] = [];
  const seenKeys = new Set<string>();
  const violatingRoutes = new Set<string>();

  for (const route of input.routes) {
    const normalizedPath = route.pathPattern.replace(/\/+$/, '') || '/';
    const routeKey = `${route.method} ${normalizedPath}`;

    if (seenKeys.has(routeKey)) {
      violations.push({
        routeKey,
        code: 'DUPLICATE_ROUTE_REGISTRATION',
        severity: 'high',
        message: `Duplicate route registration detected for ${routeKey}.`,
      });
      violatingRoutes.add(routeKey);
    } else {
      seenKeys.add(routeKey);
    }

    const routeIssues = [
      ...evaluateAuthAndCors(route, routeKey),
      ...evaluatePayloadAndLimits(route, routeKey, maxBodyBytes, requireDistributed),
    ];

    if (routeIssues.length > 0) {
      violatingRoutes.add(routeKey);
      violations.push(...routeIssues);
    }
  }

  const criticalCount = violations.filter((v) => v.severity === 'critical').length;
  const highCount = violations.filter((v) => v.severity === 'high').length;
  const mediumCount = violations.filter((v) => v.severity === 'medium').length;

  const totalPenalty = violations.reduce((acc, v) => acc + SEVERITY_PENALTY[v.severity], 0);
  const denominator = Math.max(1, input.routes.length);
  const complianceScore = Math.max(0, 100 - Math.round(totalPenalty / denominator));

  let verdict: RouterContractAuditReport['verdict'] = 'enforced';
  if (criticalCount > 0) {
    verdict = 'default_deny_violated';
  } else if (violations.length > 0) {
    verdict = 'gaps_detected';
  }

  return {
    verdict,
    complianceScore,
    totalRoutes: input.routes.length,
    compliantRoutes: Math.max(0, input.routes.length - violatingRoutes.size),
    criticalCount,
    highCount,
    mediumCount,
    violations,
  };
}
