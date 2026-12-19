/**
 * SLSA Supply-Chain Provenance & Container `@sha256:` Digest Verifier.
 *
 * Audits Dockerfiles and release manifests for reproducible builds:
 * - Enforces immutable `@sha256:<64-hex>` digest pinning on every external
 *   `FROM` base image (skipping `scratch` and intra-file multi-stage aliases).
 * - Validates SLSA Build provenance attestation fields (builder allowlist,
 *   source repository match, subject digest match, signature freshness).
 * - Emits a deterministic deploy-gate verdict and SLSA compliance score.
 *
 * @module services/platform/slsa-digest-verifier
 */

export interface SlsaProvenanceAttestation {
  readonly subjectDigest: string;
  readonly builderId: string;
  readonly sourceRepoUri: string;
  readonly slsaLevel: 1 | 2 | 3;
  readonly signedAtIso: string;
}

interface SlsaVerificationInput {
  readonly dockerfileName: string;
  readonly dockerfileContent: string;
  readonly expectedImageDigest?: string;
  readonly provenance?: SlsaProvenanceAttestation;
  readonly trustedBuilders?: readonly string[];
  readonly expectedRepoUri?: string;
  readonly maxAttestationAgeHours?: number;
  readonly nowIso?: string;
}

interface BaseImageFinding {
  readonly line: number;
  readonly imageRef: string;
  readonly pinned: boolean;
  readonly digest?: string;
  readonly reason?: string;
}

type SlsaReleaseVerdict = 'allow_release' | 'warn_unverified_attestation' | 'block_unpinned_digest';

interface SlsaVerificationReport {
  readonly dockerfileName: string;
  readonly totalExternalBaseImages: number;
  readonly pinnedBaseImages: number;
  readonly findings: readonly BaseImageFinding[];
  readonly provenanceValid: boolean;
  readonly provenanceIssues: readonly string[];
  readonly complianceScore: number;
  readonly verdict: SlsaReleaseVerdict;
}

const SHA256_DIGEST_RE = /^sha256:[a-f0-9]{64}$/;
const IMAGE_DIGEST_RE = /@(sha256:[a-f0-9]{64})$/;
const DEFAULT_TRUSTED_BUILDERS: readonly string[] = [
  'https://cloudbuild.googleapis.com/GoogleHostedWorker',
  'https://github.com/slsa-framework/slsa-github-generator/.github/workflows/generator_container_slsa3.yml',
];
const DEFAULT_MAX_ATTESTATION_AGE_HOURS = 168; // 7 days

function parseFromDirective(rawLine: string): { imageRef: string; stageAlias?: string } | null {
  const trimmed = rawLine.trim();
  if (!/^FROM\s+/i.test(trimmed)) return null;
  const tokens = trimmed.split(/\s+/).slice(1);
  let idx = 0;
  while (idx < tokens.length && tokens[idx]?.startsWith('--')) {
    idx += 1;
  }
  const imageRef = tokens[idx];
  if (imageRef === undefined || imageRef === '') return null;
  const asKeyword = tokens[idx + 1];
  const alias = tokens[idx + 2];
  const stageAlias =
    asKeyword !== undefined && asKeyword.toLowerCase() === 'as' && alias !== undefined
      ? alias.toLowerCase()
      : undefined;
  return { imageRef, stageAlias };
}

function inspectDockerfileBaseImages(dockerfileContent: string): BaseImageFinding[] {
  const lines = dockerfileContent.split(/\r?\n/);
  const stageAliases = new Set<string>();
  const findings: BaseImageFinding[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const parsed = parseFromDirective(lines[i] ?? '');
    if (parsed === null) continue;
    const lowerRef = parsed.imageRef.toLowerCase();
    if (parsed.stageAlias !== undefined) {
      stageAliases.add(parsed.stageAlias);
    }
    if (lowerRef === 'scratch' || stageAliases.has(lowerRef)) {
      continue;
    }
    const match = IMAGE_DIGEST_RE.exec(parsed.imageRef);
    if (match !== null && match[1] !== undefined) {
      findings.push({
        line: i + 1,
        imageRef: parsed.imageRef,
        pinned: true,
        digest: match[1],
      });
    } else {
      findings.push({
        line: i + 1,
        imageRef: parsed.imageRef,
        pinned: false,
        reason: 'missing_immutable_sha256_digest',
      });
    }
  }
  return findings;
}

function verifyProvenance(input: SlsaVerificationInput): string[] {
  const issues: string[] = [];
  const prov = input.provenance;
  if (prov === undefined) {
    return ['missing_slsa_provenance_attestation'];
  }
  if (!SHA256_DIGEST_RE.test(prov.subjectDigest)) {
    issues.push('invalid_subject_digest_format');
  }
  if (input.expectedImageDigest !== undefined && prov.subjectDigest !== input.expectedImageDigest) {
    issues.push('subject_digest_mismatch');
  }
  const trusted = input.trustedBuilders ?? DEFAULT_TRUSTED_BUILDERS;
  if (!trusted.includes(prov.builderId)) {
    issues.push(`untrusted_builder:${prov.builderId}`);
  }
  if (input.expectedRepoUri !== undefined && prov.sourceRepoUri !== input.expectedRepoUri) {
    issues.push('source_repo_uri_mismatch');
  }
  if (prov.slsaLevel < 2) {
    issues.push(`slsa_level_below_minimum:${prov.slsaLevel}`);
  }
  const signedMs = Date.parse(prov.signedAtIso);
  const nowMs = Date.parse(input.nowIso ?? new Date().toISOString());
  const maxAgeMs = (input.maxAttestationAgeHours ?? DEFAULT_MAX_ATTESTATION_AGE_HOURS) * 3600_000;
  if (Number.isNaN(signedMs) || Number.isNaN(nowMs) || nowMs - signedMs > maxAgeMs) {
    issues.push('stale_or_invalid_attestation_timestamp');
  }
  return issues;
}

export function verifySlsaContainerSupplyChain(
  input: SlsaVerificationInput
): SlsaVerificationReport {
  const findings = inspectDockerfileBaseImages(input.dockerfileContent);
  const totalExternalBaseImages = findings.length;
  const pinnedBaseImages = findings.filter((f) => f.pinned).length;
  const allPinned = pinnedBaseImages === totalExternalBaseImages;

  const provenanceIssues = verifyProvenance(input);
  const provenanceValid = provenanceIssues.length === 0;

  const pinningScore =
    totalExternalBaseImages === 0
      ? 60
      : Math.round((pinnedBaseImages / totalExternalBaseImages) * 60);
  const provenanceScore = provenanceValid ? 40 : Math.max(0, 40 - provenanceIssues.length * 15);
  const complianceScore = Math.min(100, pinningScore + provenanceScore);

  let verdict: SlsaReleaseVerdict = 'allow_release';
  if (!allPinned) {
    verdict = 'block_unpinned_digest';
  } else if (!provenanceValid) {
    verdict = 'warn_unverified_attestation';
  }

  return {
    dockerfileName: input.dockerfileName,
    totalExternalBaseImages,
    pinnedBaseImages,
    findings,
    provenanceValid,
    provenanceIssues,
    complianceScore,
    verdict,
  };
}
