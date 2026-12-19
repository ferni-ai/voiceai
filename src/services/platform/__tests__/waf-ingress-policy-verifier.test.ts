import { describe, expect, it } from 'vitest';
import { verifyWafIngressPolicy } from '../waf-ingress-policy-verifier.js';

describe('verifyWafIngressPolicy', () => {
  it('passes a fully isolated Terraform-managed service behind Cloud Armor WAF', () => {
    const report = verifyWafIngressPolicy({
      expectedProdProjectPrefix: 'ferni-prod',
      maxAllowedRateLimitRpm: 300,
      services: [
        {
          serviceName: 'ferni-web-ui',
          gcpProject: 'ferni-prod-us',
          environment: 'prod',
          ingress: 'internal-and-cloud-load-balancing',
          behindExternalHttpsLb: true,
          cloudArmor: {
            policyName: 'ferni-edge-waf-v1',
            owaspRuleSetEnabled: true,
            rateLimitRpm: 240,
            adaptiveProtectionEnabled: true,
          },
          sharedWithUnrelatedWorkloads: false,
          managedByTerraform: true,
          minTlsVersion: '1.3',
        },
      ],
    });

    expect(report.verdict).toBe('compliant');
    expect(report.postureScore).toBe(100);
    expect(report.compliantServices).toBe(1);
    expect(report.findings).toHaveLength(0);
  });

  it('flags critical exposure on --ingress all, missing Cloud Armor, and shared project blast radius', () => {
    const report = verifyWafIngressPolicy({
      expectedProdProjectPrefix: 'ferni-prod',
      services: [
        {
          serviceName: 'john-bogle-ui',
          gcpProject: 'johnb-2025',
          environment: 'prod',
          ingress: 'all',
          behindExternalHttpsLb: false,
          cloudArmor: null,
          sharedWithUnrelatedWorkloads: true,
          managedByTerraform: false,
          minTlsVersion: '1.1',
        },
      ],
    });

    expect(report.verdict).toBe('critical_exposure');
    expect(report.criticalCount).toBe(3);
    expect(report.highCount).toBe(2);
    expect(report.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining([
        'UNGUARDED_INGRESS_ALL',
        'MISSING_CLOUD_ARMOR',
        'SHARED_PROJECT_BLAST_RADIUS',
        'UNMANAGED_BY_TERRAFORM',
        'WEAK_TLS_FLOOR',
      ])
    );
  });

  it('allows internal-only services without an external load balancer or Cloud Armor', () => {
    const report = verifyWafIngressPolicy({
      services: [
        {
          serviceName: 'ferni-worker-internal',
          gcpProject: 'ferni-prod',
          environment: 'prod',
          ingress: 'internal',
          behindExternalHttpsLb: false,
          cloudArmor: null,
          managedByTerraform: true,
        },
      ],
    });

    expect(report.verdict).toBe('compliant');
    expect(report.findings).toHaveLength(0);
  });

  it('returns hardening_required when OWASP rules are disabled or rate limit exceeds cap', () => {
    const report = verifyWafIngressPolicy({
      maxAllowedRateLimitRpm: 200,
      services: [
        {
          serviceName: 'ferni-api-staging',
          gcpProject: 'ferni-staging',
          environment: 'staging',
          ingress: 'internal-and-cloud-load-balancing',
          behindExternalHttpsLb: true,
          cloudArmor: {
            policyName: 'staging-waf',
            owaspRuleSetEnabled: false,
            rateLimitRpm: 1500,
          },
          managedByTerraform: true,
        },
      ],
    });

    expect(report.verdict).toBe('hardening_required');
    expect(report.criticalCount).toBe(0);
    expect(report.mediumCount).toBe(2);
    expect(report.findings.map((f) => f.code)).toEqual([
      'OWASP_RULES_DISABLED',
      'EXCESSIVE_RATE_LIMIT',
    ]);
  });
});
