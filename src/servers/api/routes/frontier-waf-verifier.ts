/**
 * Frontier Admin Route: Edge WAF, Cloud Run Ingress & Project Isolation Verifier.
 *
 * Mounted behind `requireAdmin` at `POST /api/workers/waf-ingress-verify`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  verifyWafIngressPolicy,
  type CloudArmorPolicyConfig,
  type CloudRunIngressMode,
  type ServiceIngressTarget,
  type WafIngressPolicyInput,
} from '../../../services/platform/waf-ingress-policy-verifier.js';

interface WafVerifyBody {
  services?: unknown;
  maxAllowedRateLimitRpm?: number;
  expectedProdProjectPrefix?: string;
}

const VALID_INGRESS = new Set<CloudRunIngressMode>([
  'all',
  'internal-and-cloud-load-balancing',
  'internal',
]);
const VALID_ENVS = new Set(['prod', 'staging', 'dev']);

function parseCloudArmor(raw: unknown): CloudArmorPolicyConfig | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  if (
    typeof c.policyName !== 'string' ||
    typeof c.owaspRuleSetEnabled !== 'boolean' ||
    typeof c.rateLimitRpm !== 'number'
  ) {
    return null;
  }
  return {
    policyName: c.policyName,
    owaspRuleSetEnabled: c.owaspRuleSetEnabled,
    rateLimitRpm: c.rateLimitRpm,
    adaptiveProtectionEnabled:
      typeof c.adaptiveProtectionEnabled === 'boolean' ? c.adaptiveProtectionEnabled : undefined,
  };
}

const VALID_TLS = new Set(['1.0', '1.1', '1.2', '1.3']);

function parseSingleService(item: unknown): ServiceIngressTarget | null {
  if (typeof item !== 'object' || item === null) return null;
  const c = item as Record<string, unknown>;
  if (
    typeof c.serviceName !== 'string' ||
    typeof c.gcpProject !== 'string' ||
    typeof c.environment !== 'string' ||
    !VALID_ENVS.has(c.environment) ||
    typeof c.ingress !== 'string' ||
    !VALID_INGRESS.has(c.ingress as CloudRunIngressMode) ||
    typeof c.behindExternalHttpsLb !== 'boolean' ||
    typeof c.managedByTerraform !== 'boolean'
  ) {
    return null;
  }
  const minTls =
    typeof c.minTlsVersion === 'string' && VALID_TLS.has(c.minTlsVersion)
      ? (c.minTlsVersion as ServiceIngressTarget['minTlsVersion'])
      : undefined;
  return {
    serviceName: c.serviceName,
    gcpProject: c.gcpProject,
    environment: c.environment as ServiceIngressTarget['environment'],
    ingress: c.ingress as CloudRunIngressMode,
    behindExternalHttpsLb: c.behindExternalHttpsLb,
    cloudArmor: parseCloudArmor(c.cloudArmor),
    sharedWithUnrelatedWorkloads:
      typeof c.sharedWithUnrelatedWorkloads === 'boolean'
        ? c.sharedWithUnrelatedWorkloads
        : undefined,
    managedByTerraform: c.managedByTerraform,
    minTlsVersion: minTls,
  };
}

function parseServices(raw: unknown): ServiceIngressTarget[] | null {
  if (!Array.isArray(raw)) return null;
  const list: ServiceIngressTarget[] = [];
  for (const item of raw) {
    const parsed = parseSingleService(item);
    if (!parsed) return null;
    list.push(parsed);
  }
  return list;
}

export async function handleFrontierWafVerifyRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<WafVerifyBody>(req);
  if (body === null || typeof body !== 'object') {
    sendError(res, 'Request body must be valid JSON', 400);
    return true;
  }

  const services = parseServices(body.services);
  if (services === null) {
    sendError(res, 'services must be an array of ServiceIngressTarget records', 400);
    return true;
  }

  const input: WafIngressPolicyInput = {
    services,
    maxAllowedRateLimitRpm: body.maxAllowedRateLimitRpm,
    expectedProdProjectPrefix: body.expectedProdProjectPrefix,
  };

  sendJSON(res, { report: verifyWafIngressPolicy(input) });
  return true;
}
