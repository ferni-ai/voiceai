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
});
