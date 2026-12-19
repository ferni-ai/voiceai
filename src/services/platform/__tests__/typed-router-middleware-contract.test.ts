import { describe, expect, it } from 'vitest';
import { auditTypedRouterContract } from '../typed-router-middleware-contract.js';

describe('auditTypedRouterContract', () => {
  it('enforces a clean default-deny route table with distributed rate limiting', () => {
    const report = auditTypedRouterContract({
      routes: [
        {
          method: 'POST',
          pathPattern: '/api/finops/router-contract-audit',
          authMode: 'admin',
          corsPolicy: 'allowlist',
          maxBodyBytes: 65_536,
          rateLimitBacking: 'redis',
          schemaValidated: true,
        },
        {
          method: 'GET',
          pathPattern: '/healthz',
          authMode: 'public',
          publicJustification: 'Cloud Run liveness probe',
          corsPolicy: 'same-origin',
          rateLimitBacking: 'cloud-armor',
          schemaValidated: true,
        },
      ],
    });

    expect(report.verdict).toBe('enforced');
    expect(report.complianceScore).toBe(100);
    expect(report.compliantRoutes).toBe(2);
    expect(report.violations).toHaveLength(0);
  });

  it('flags critical violations on unauthenticated mutations and wildcard CORS with credentials', () => {
    const report = auditTypedRouterContract({
      routes: [
        {
          method: 'DELETE',
          pathPattern: '/api/users/account',
          authMode: 'public',
          corsPolicy: 'wildcard-credentials',
          rateLimitBacking: 'none',
          schemaValidated: false,
        },
      ],
    });

    expect(report.verdict).toBe('default_deny_violated');
    expect(report.criticalCount).toBe(2);
    expect(report.violations.map((v) => v.code)).toEqual(
      expect.arrayContaining([
        'UNAUTHENTICATED_MUTATION',
        'WILDCARD_CORS_CREDENTIALS',
        'MISSING_OR_OVERSIZED_BODY_LIMIT',
        'UNVALIDATED_MUTATION_BODY',
        'NON_DISTRIBUTED_RATE_LIMIT',
      ])
    );
  });

  it('detects duplicate route registrations normalized by trailing slash', () => {
    const report = auditTypedRouterContract({
      routes: [
        {
          method: 'GET',
          pathPattern: '/api/workers/stats',
          authMode: 'admin',
          corsPolicy: 'allowlist',
          rateLimitBacking: 'redis',
          schemaValidated: true,
        },
        {
          method: 'GET',
          pathPattern: '/api/workers/stats/',
          authMode: 'admin',
          corsPolicy: 'allowlist',
          rateLimitBacking: 'redis',
          schemaValidated: true,
        },
      ],
    });

    expect(report.verdict).toBe('gaps_detected');
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]?.code).toBe('DUPLICATE_ROUTE_REGISTRATION');
  });

  it('flags process-local memory rate limiting when distributed backing is required', () => {
    const report = auditTypedRouterContract({
      requireDistributedRateLimit: true,
      routes: [
        {
          method: 'POST',
          pathPattern: '/api/session/start',
          authMode: 'user',
          corsPolicy: 'allowlist',
          maxBodyBytes: 32_768,
          rateLimitBacking: 'memory-only',
          schemaValidated: true,
        },
      ],
    });

    expect(report.verdict).toBe('gaps_detected');
    expect(report.mediumCount).toBe(1);
    expect(report.violations[0]?.code).toBe('NON_DISTRIBUTED_RATE_LIMIT');
  });
});
