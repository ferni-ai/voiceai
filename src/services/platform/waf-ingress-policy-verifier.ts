/**
 * Edge WAF, Cloud Run Ingress & Project Blast-Radius Policy Verifier.
 *
 * Pure, deterministic verifier that audits Cloud Run services and edge gateways
 * against SOTA infrastructure isolation controls:
 * 1. Cloud Run ingress posture (rejects unguarded `--ingress all` without LB/WAF)
 * 2. Cloud Armor WAF policy attachment, OWASP rule coverage & rate-limit caps
 * 3. GCP project blast-radius isolation (detects shared-project prod deployments)
 * 4. Terraform remote-state governance & TLS floor enforcement
 *
 * @module services/platform/waf-ingress-policy-verifier
 */

export type CloudRunIngressMode = 'all' | 'internal-and-cloud-load-balancing' | 'internal';

export interface CloudArmorPolicyConfig {
  readonly policyName: string;
  readonly owaspRuleSetEnabled: boolean;
  readonly rateLimitRpm: number;
  readonly adaptiveProtectionEnabled?: boolean;
}

export interface ServiceIngressTarget {
  readonly serviceName: string;
  readonly gcpProject: string;
  readonly environment: 'prod' | 'staging' | 'dev';
  readonly ingress: CloudRunIngressMode;
  readonly behindExternalHttpsLb: boolean;
  readonly cloudArmor?: CloudArmorPolicyConfig | null;
  readonly sharedWithUnrelatedWorkloads?: boolean;
  readonly managedByTerraform: boolean;
  readonly minTlsVersion?: '1.0' | '1.1' | '1.2' | '1.3';
}

export interface WafIngressPolicyInput {
  readonly services: readonly ServiceIngressTarget[];
  readonly maxAllowedRateLimitRpm?: number;
  readonly expectedProdProjectPrefix?: string;
}

type FindingSeverity = 'critical' | 'high' | 'medium' | 'low';

interface IngressFinding {
  readonly serviceName: string;
  readonly code:
    | 'UNGUARDED_INGRESS_ALL'
    | 'MISSING_CLOUD_ARMOR'
    | 'OWASP_RULES_DISABLED'
    | 'EXCESSIVE_RATE_LIMIT'
    | 'SHARED_PROJECT_BLAST_RADIUS'
    | 'UNMANAGED_BY_TERRAFORM'
    | 'WEAK_TLS_FLOOR';
  readonly severity: FindingSeverity;
  readonly message: string;
  readonly remediation: string;
}

interface ServicePostureSummary {
  readonly serviceName: string;
  readonly gcpProject: string;
  readonly ingress: CloudRunIngressMode;
  readonly compliant: boolean;
  readonly findingCount: number;
  readonly highestSeverity: FindingSeverity | 'none';
}

interface WafIngressAuditReport {
  readonly verdict: 'compliant' | 'hardening_required' | 'critical_exposure';
  readonly postureScore: number;
  readonly totalServices: number;
  readonly compliantServices: number;
  readonly criticalCount: number;
  readonly highCount: number;
  readonly mediumCount: number;
  readonly lowCount: number;
  readonly services: readonly ServicePostureSummary[];
  readonly findings: readonly IngressFinding[];
}

const DEFAULT_MAX_RPM = 600;
const SEVERITY_WEIGHT: Record<FindingSeverity, number> = {
  critical: 30,
  high: 15,
  medium: 7,
  low: 3,
};
const SEVERITY_RANK: Record<FindingSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function evaluateEdgeIngress(svc: ServiceIngressTarget, maxRpm: number): IngressFinding[] {
  const findings: IngressFinding[] = [];
  const isProd = svc.environment === 'prod';

  if (svc.ingress === 'all') {
    findings.push({
      serviceName: svc.serviceName,
      code: 'UNGUARDED_INGRESS_ALL',
      severity: isProd ? 'critical' : 'high',
      message: `${svc.serviceName} uses --ingress all, exposing the Cloud Run URL directly to the public internet.`,
      remediation:
        'Route external traffic through an External HTTPS Load Balancer and restrict ingress to internal-and-cloud-load-balancing.',
    });
  }

  const requiresWaf = svc.ingress !== 'internal';
  if (requiresWaf && (!svc.behindExternalHttpsLb || !svc.cloudArmor)) {
    findings.push({
      serviceName: svc.serviceName,
      code: 'MISSING_CLOUD_ARMOR',
      severity: isProd ? 'critical' : 'medium',
      message: `${svc.serviceName} lacks an External HTTPS LB with an attached Cloud Armor WAF policy.`,
      remediation:
        'Attach a Terraform-managed Cloud Armor security policy to the HTTPS LB backend service.',
    });
    return findings;
  }

  if (svc.cloudArmor) {
    if (!svc.cloudArmor.owaspRuleSetEnabled) {
      findings.push({
        serviceName: svc.serviceName,
        code: 'OWASP_RULES_DISABLED',
        severity: isProd ? 'high' : 'medium',
        message: `Cloud Armor policy ${svc.cloudArmor.policyName} has OWASP CRS rules disabled.`,
        remediation: 'Enable OWASP preconfigured WAF rules (sqli, xss, rce, lfi) in Cloud Armor.',
      });
    }
    if (svc.cloudArmor.rateLimitRpm > maxRpm || svc.cloudArmor.rateLimitRpm <= 0) {
      findings.push({
        serviceName: svc.serviceName,
        code: 'EXCESSIVE_RATE_LIMIT',
        severity: 'medium',
        message: `Cloud Armor rate limit (${svc.cloudArmor.rateLimitRpm} rpm) exceeds policy cap (${maxRpm} rpm) or is unset.`,
        remediation: `Configure Cloud Armor throttle/rate_based_ban rule at <= ${maxRpm} req/min per IP.`,
      });
    }
  }

  return findings;
}

function evaluateIsolationAndGovernance(
  svc: ServiceIngressTarget,
  expectedProdPrefix: string | undefined
): IngressFinding[] {
  const findings: IngressFinding[] = [];
  const isProd = svc.environment === 'prod';
  const prefixMismatch =
    isProd &&
    expectedProdPrefix !== undefined &&
    expectedProdPrefix.length > 0 &&
    !svc.gcpProject.startsWith(expectedProdPrefix);

  if (svc.sharedWithUnrelatedWorkloads || prefixMismatch) {
    findings.push({
      serviceName: svc.serviceName,
      code: 'SHARED_PROJECT_BLAST_RADIUS',
      severity: isProd ? 'critical' : 'high',
      message: `${svc.serviceName} runs in project ${svc.gcpProject} with shared blast radius.`,
      remediation:
        'Isolate workload into a dedicated environment-scoped GCP project with separate IAM, Firestore, and billing.',
    });
  }

  if (!svc.managedByTerraform) {
    findings.push({
      serviceName: svc.serviceName,
      code: 'UNMANAGED_BY_TERRAFORM',
      severity: isProd ? 'high' : 'low',
      message: `${svc.serviceName} infrastructure is not managed declaratively via Terraform remote state.`,
      remediation:
        'Import or provision the service and LB/WAF resources in Terraform with GCS state.',
    });
  }

  if (svc.minTlsVersion === '1.0' || svc.minTlsVersion === '1.1') {
    findings.push({
      serviceName: svc.serviceName,
      code: 'WEAK_TLS_FLOOR',
      severity: 'high',
      message: `${svc.serviceName} permits legacy TLS ${svc.minTlsVersion}.`,
      remediation: 'Enforce TLS 1.2+ (preferably TLS 1.3) on the HTTPS load balancer SSL policy.',
    });
  }

  return findings;
}

function highestSeverityOf(findings: readonly IngressFinding[]): FindingSeverity | 'none' {
  let best: FindingSeverity | 'none' = 'none';
  let bestRank = 0;
  for (const f of findings) {
    const rank = SEVERITY_RANK[f.severity];
    if (rank > bestRank) {
      bestRank = rank;
      best = f.severity;
    }
  }
  return best;
}

export function verifyWafIngressPolicy(input: WafIngressPolicyInput): WafIngressAuditReport {
  const maxRpm = input.maxAllowedRateLimitRpm ?? DEFAULT_MAX_RPM;
  const allFindings: IngressFinding[] = [];
  const summaries: ServicePostureSummary[] = [];

  for (const svc of input.services) {
    const svcFindings = [
      ...evaluateEdgeIngress(svc, maxRpm),
      ...evaluateIsolationAndGovernance(svc, input.expectedProdProjectPrefix),
    ];
    allFindings.push(...svcFindings);
    summaries.push({
      serviceName: svc.serviceName,
      gcpProject: svc.gcpProject,
      ingress: svc.ingress,
      compliant: svcFindings.length === 0,
      findingCount: svcFindings.length,
      highestSeverity: highestSeverityOf(svcFindings),
    });
  }

  const criticalCount = allFindings.filter((f) => f.severity === 'critical').length;
  const highCount = allFindings.filter((f) => f.severity === 'high').length;
  const mediumCount = allFindings.filter((f) => f.severity === 'medium').length;
  const lowCount = allFindings.filter((f) => f.severity === 'low').length;

  const totalPenalty = allFindings.reduce((acc, f) => acc + SEVERITY_WEIGHT[f.severity], 0);
  const serviceCount = Math.max(1, input.services.length);
  const normalizedPenalty = Math.round(totalPenalty / serviceCount);
  const postureScore = Math.max(0, 100 - normalizedPenalty);

  let verdict: WafIngressAuditReport['verdict'] = 'compliant';
  if (criticalCount > 0) {
    verdict = 'critical_exposure';
  } else if (allFindings.length > 0) {
    verdict = 'hardening_required';
  }

  return {
    verdict,
    postureScore,
    totalServices: input.services.length,
    compliantServices: summaries.filter((s) => s.compliant).length,
    criticalCount,
    highCount,
    mediumCount,
    lowCount,
    services: summaries,
    findings: allFindings,
  };
}
