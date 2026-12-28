import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(process.cwd(), 'infra/terraform');

function readTf(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

describe('Ferni Terraform IaC contract (project isolation + Cloud Armor WAF)', () => {
  it('isolates ferni-prod and ferni-dev with dedicated GCS remote state backends', () => {
    const prod = readTf('environments/prod/main.tf');
    const dev = readTf('environments/dev/main.tf');

    expect(prod).toContain('backend "gcs"');
    expect(prod).toContain('ferni-terraform-state-prod');
    expect(prod).toContain('project_id  = "ferni-prod"');
    expect(prod).not.toContain('johnb-2025');

    expect(dev).toContain('backend "gcs"');
    expect(dev).toContain('ferni-terraform-state-dev');
    expect(dev).toContain('project_id  = "ferni-dev"');
    expect(dev).not.toContain('johnb-2025');

    expect(prod).toContain('INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER');
    expect(dev).toContain('INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER');
  });

  it('enforces least-privilege service accounts without owner or editor roles', () => {
    const projectMod = readTf('modules/ferni-project/main.tf');

    expect(projectMod).toContain('ferni-ui-sa');
    expect(projectMod).toContain('ferni-agent-sa');
    expect(projectMod).toContain('ferni-worker-sa');
    expect(projectMod).not.toContain('roles/owner');
    expect(projectMod).not.toContain('roles/editor');
    expect(projectMod).toContain('bigquerystorage.googleapis.com');
  });

  it('fronts john-bogle-ui with External HTTPS LB, Serverless NEG, and Cloud Armor WAF', () => {
    const edgeMod = readTf('modules/edge-waf-lb/main.tf');

    expect(edgeMod).toContain('google_compute_security_policy');
    expect(edgeMod).toContain('layer_7_ddos_defense_config');
    expect(edgeMod).toContain('sqli-v33-stable');
    expect(edgeMod).toContain('xss-v33-stable');
    expect(edgeMod).toContain('SERVERLESS');
    expect(edgeMod).toContain('EXTERNAL_MANAGED');
    expect(edgeMod).toContain('https_redirect         = true');
    expect(edgeMod).toContain(
      'security_policy       = google_compute_security_policy.ferni_waf.id'
    );
  });

  it('runs every deny rule before both throttles, and the token limit before the global one (Cloud Armor is first-match)', () => {
    const rules = readTf('modules/edge-waf-lb/main.tf')
      .split(/^ {2}rule \{$/m)
      .slice(1)
      .map((block) => ({
        action: /action\s*=\s*"([^"]+)"/.exec(block)?.[1] ?? '',
        priority: Number(/priority\s*=\s*(\d+)/.exec(block)?.[1]),
        description: /description\s*=\s*"([^"]+)"/.exec(block)?.[1] ?? '',
      }));
    const globalThrottle = rules.find((r) => r.description.startsWith('Global rate limit'));
    const tokenLimit = rules.find((r) => r.description.startsWith('Stricter rate limit'));
    const denies = rules.filter((r) => r.action.startsWith('deny'));

    expect(rules.every((r) => Number.isInteger(r.priority))).toBe(true);
    expect(globalThrottle?.action).toBe('throttle');
    expect(tokenLimit?.action).toBe('throttle');
    expect(denies.map((r) => r.description)).toEqual([
      'Block SQL injection attacks',
      'Block XSS attacks',
      'Block automated vulnerability scanners',
    ]);
    const firstThrottleAt = Math.min(
      tokenLimit?.priority ?? Number.NaN,
      globalThrottle?.priority ?? Number.NaN
    );
    for (const rule of denies) {
      expect(rule.priority).toBeLessThan(firstThrottleAt);
    }
    expect(tokenLimit?.priority).toBeLessThan(globalThrottle?.priority ?? Number.NaN);
    expect(Math.max(...rules.map((r) => r.priority))).toBe(2147483647);
    expect(rules.at(-1)?.description).toBe('Default allow rule');
  });
});
