/**
 * Frontier Admin Route: SLSA Supply-Chain & Container `@sha256:` Digest Verifier.
 *
 * Mounted behind `requireAdmin` at `POST /api/dora/slsa-verify`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  verifySlsaContainerSupplyChain,
  type SlsaProvenanceAttestation,
} from '../../../services/platform/slsa-digest-verifier.js';

interface SlsaVerifyBody {
  dockerfileName?: string;
  dockerfileContent?: string;
  expectedImageDigest?: string;
  expectedRepoUri?: string;
  trustedBuilders?: string[];
  maxAttestationAgeHours?: number;
  provenance?: Partial<SlsaProvenanceAttestation>;
}

function parseProvenance(
  raw: Partial<SlsaProvenanceAttestation> | undefined
): SlsaProvenanceAttestation | undefined {
  if (raw === undefined) return undefined;
  if (
    typeof raw.subjectDigest !== 'string' ||
    typeof raw.builderId !== 'string' ||
    typeof raw.sourceRepoUri !== 'string' ||
    typeof raw.signedAtIso !== 'string' ||
    (raw.slsaLevel !== 1 && raw.slsaLevel !== 2 && raw.slsaLevel !== 3)
  ) {
    return undefined;
  }
  return {
    subjectDigest: raw.subjectDigest,
    builderId: raw.builderId,
    sourceRepoUri: raw.sourceRepoUri,
    slsaLevel: raw.slsaLevel,
    signedAtIso: raw.signedAtIso,
  };
}

export async function handleFrontierSlsaVerifyRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<SlsaVerifyBody>(req);
  if (body === null || typeof body !== 'object') {
    sendError(res, 'Request body must be valid JSON', 400);
    return true;
  }

  if (
    typeof body.dockerfileName !== 'string' ||
    body.dockerfileName.trim() === '' ||
    typeof body.dockerfileContent !== 'string'
  ) {
    sendError(res, 'dockerfileName and dockerfileContent are required', 400);
    return true;
  }

  const report = verifySlsaContainerSupplyChain({
    dockerfileName: body.dockerfileName.trim(),
    dockerfileContent: body.dockerfileContent,
    expectedImageDigest: body.expectedImageDigest,
    expectedRepoUri: body.expectedRepoUri,
    trustedBuilders: Array.isArray(body.trustedBuilders) ? body.trustedBuilders : undefined,
    maxAttestationAgeHours: body.maxAttestationAgeHours,
    provenance: parseProvenance(body.provenance),
  });

  sendJSON(res, { report });
  return true;
}
