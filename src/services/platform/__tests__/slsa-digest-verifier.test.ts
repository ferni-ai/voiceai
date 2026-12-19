import { describe, expect, it } from 'vitest';
import { verifySlsaContainerSupplyChain } from '../slsa-digest-verifier.js';

const DIGEST_A = `sha256:${'a'.repeat(64)}`;
const DIGEST_B = `sha256:${'b'.repeat(64)}`;

describe('slsa-digest-verifier', () => {
  it('allows release with 100 compliance score when base images are pinned and SLSA L3 provenance is valid', () => {
    const report = verifySlsaContainerSupplyChain({
      dockerfileName: 'Dockerfile.voice-agent',
      dockerfileContent: [
        `FROM --platform=linux/amd64 node:22-slim@${DIGEST_A} AS builder`,
        'RUN npm ci',
        'FROM builder AS runtime',
        'FROM scratch AS empty',
      ].join('\n'),
      expectedImageDigest: DIGEST_B,
      expectedRepoUri: 'https://github.com/ferni-ai/voiceai',
      nowIso: '2026-12-19T12:00:00Z',
      provenance: {
        subjectDigest: DIGEST_B,
        builderId: 'https://cloudbuild.googleapis.com/GoogleHostedWorker',
        sourceRepoUri: 'https://github.com/ferni-ai/voiceai',
        slsaLevel: 3,
        signedAtIso: '2026-12-19T10:00:00Z',
      },
    });

    expect(report.totalExternalBaseImages).toBe(1);
    expect(report.pinnedBaseImages).toBe(1);
    expect(report.provenanceValid).toBe(true);
    expect(report.complianceScore).toBe(100);
    expect(report.verdict).toBe('allow_release');
  });

  it('blocks release when any external FROM directive uses a mutable tag without @sha256', () => {
    const report = verifySlsaContainerSupplyChain({
      dockerfileName: 'Dockerfile.api',
      dockerfileContent: 'FROM node:22-slim\nRUN npm ci',
    });

    expect(report.totalExternalBaseImages).toBe(1);
    expect(report.pinnedBaseImages).toBe(0);
    expect(report.findings[0]?.reason).toBe('missing_immutable_sha256_digest');
    expect(report.verdict).toBe('block_unpinned_digest');
  });

  it('warns when base images are pinned but provenance attestation is missing', () => {
    const report = verifySlsaContainerSupplyChain({
      dockerfileName: 'Dockerfile.worker',
      dockerfileContent: `FROM gcr.io/distroless/nodejs22-debian12@${DIGEST_A}`,
    });

    expect(report.pinnedBaseImages).toBe(1);
    expect(report.provenanceValid).toBe(false);
    expect(report.provenanceIssues).toContain('missing_slsa_provenance_attestation');
    expect(report.verdict).toBe('warn_unverified_attestation');
  });

  it('flags untrusted builders, mismatched digests, and stale attestations', () => {
    const report = verifySlsaContainerSupplyChain({
      dockerfileName: 'Dockerfile.ui',
      dockerfileContent: `FROM node:22-alpine@${DIGEST_A}`,
      expectedImageDigest: DIGEST_B,
      expectedRepoUri: 'https://github.com/ferni-ai/voiceai',
      nowIso: '2026-12-19T12:00:00Z',
      maxAttestationAgeHours: 24,
      provenance: {
        subjectDigest: DIGEST_A,
        builderId: 'https://evil.example.com/builder',
        sourceRepoUri: 'https://github.com/other/fork',
        slsaLevel: 1,
        signedAtIso: '2026-12-01T00:00:00Z',
      },
    });

    expect(report.provenanceValid).toBe(false);
    expect(report.provenanceIssues).toContain('subject_digest_mismatch');
    expect(report.provenanceIssues).toContain('untrusted_builder:https://evil.example.com/builder');
    expect(report.provenanceIssues).toContain('source_repo_uri_mismatch');
    expect(report.provenanceIssues).toContain('slsa_level_below_minimum:1');
    expect(report.provenanceIssues).toContain('stale_or_invalid_attestation_timestamp');
    expect(report.verdict).toBe('warn_unverified_attestation');
  });
});
