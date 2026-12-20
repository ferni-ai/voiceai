import { describe, expect, it } from 'vitest';
import { auditSupplyChainDigestPinning } from '../slsa-digest-pin-auditor.js';

const DIGEST_NODE =
  'node:22-slim@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const DIGEST_DISTROLESS =
  'gcr.io/distroless/nodejs22-debian12@sha256:abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';

describe('auditSupplyChainDigestPinning', () => {
  it('returns compliant with 100% coverage for digest-pinned multi-stage Dockerfiles and isolated GCS Terraform', () => {
    const report = auditSupplyChainDigestPinning({
      dockerfiles: [
        {
          path: 'Dockerfile',
          content: [
            `FROM ${DIGEST_NODE} AS builder`,
            'WORKDIR /app',
            'RUN pnpm build',
            `FROM ${DIGEST_DISTROLESS}`,
            'COPY --from=builder /app/dist ./dist',
            'USER 65532:65532',
          ].join('\n'),
        },
      ],
      terraformFiles: [
        {
          path: 'infra/prod/main.tf',
          environment: 'prod',
          content: [
            'terraform {',
            '  backend "gcs" {',
            '    bucket = "ferni-prod-tfstate"',
            '  }',
            '}',
            'provider "google" {',
            '  project = "ferni-prod"',
            '}',
            'ingress = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"',
          ].join('\n'),
        },
      ],
    });

    expect(report.verdict).toBe('compliant');
    expect(report.slsaReadinessScore).toBe(100);
    expect(report.summary.digestPinCoveragePct).toBe(100);
    expect(report.summary.totalFromStatements).toBe(2);
    expect(report.findings).toHaveLength(0);
  });

  it('flags floating :latest tags and tag-only unpinned base images as critical', () => {
    const report = auditSupplyChainDigestPinning({
      dockerfiles: [
        {
          path: 'Dockerfile.worker',
          content: ['FROM node:latest AS build', 'FROM python:3.12-slim', 'USER appuser'].join(
            '\n'
          ),
        },
      ],
    });

    expect(report.verdict).toBe('non_compliant');
    expect(report.summary.digestPinCoveragePct).toBe(0);
    expect(report.summary.criticalCount).toBe(2);
    expect(report.findings.map((f) => f.ruleId)).toEqual([
      'DOCKER_FLOATING_LATEST',
      'DOCKER_UNPINNED_IMAGE',
    ]);
  });

  it('returns warnings_only when digests are pinned but runtime stage lacks non-root USER or allows open ingress', () => {
    const report = auditSupplyChainDigestPinning({
      dockerfiles: [
        {
          path: 'Dockerfile.ui',
          content: [`FROM ${DIGEST_NODE}`, 'CMD ["node", "server.js"]'].join('\n'),
        },
      ],
      terraformFiles: [
        {
          path: 'infra/ui/run.tf',
          content: 'ingress = "INGRESS_TRAFFIC_ALL"\n',
        },
      ],
    });

    expect(report.verdict).toBe('warnings_only');
    expect(report.summary.criticalCount).toBe(0);
    expect(report.summary.warningCount).toBe(2);
    expect(report.findings.map((f) => f.ruleId)).toEqual([
      'DOCKER_MISSING_NON_ROOT_USER',
      'TF_OPEN_CLOUD_RUN_INGRESS',
    ]);
  });

  it('flags legacy shared johnb-2025 GCP project and missing GCS Terraform backend as critical', () => {
    const report = auditSupplyChainDigestPinning({
      dockerfiles: [],
      terraformFiles: [
        {
          path: 'infra/legacy/main.tf',
          content: [
            'terraform {',
            '  required_version = ">= 1.7"',
            '}',
            'provider "google" {',
            '  project = "johnb-2025"',
            '}',
          ].join('\n'),
        },
      ],
    });

    expect(report.verdict).toBe('non_compliant');
    expect(report.summary.criticalCount).toBe(2);
    expect(report.findings.map((f) => f.ruleId)).toEqual([
      'TF_SHARED_GCP_PROJECT',
      'TF_MISSING_GCS_BACKEND',
    ]);
  });
});
