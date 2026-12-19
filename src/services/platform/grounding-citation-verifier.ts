/**
 * Conversational Grounding & Provenance Citation Verifier.
 *
 * Pure L2/L3 pre-TTS verification engine that cross-checks candidate spoken
 * claims against retrieved bi-temporal memory and tool evidence spans. Flags
 * unsupported factual assertions and stale superseded facts, returning a
 * deterministic TTS gate verdict and concise repair directive.
 *
 * Zero vendor SDKs, zero network I/O, zero PII logging.
 *
 * @module services/platform/grounding-citation-verifier
 */

type ClaimKind = 'memory_fact' | 'tool_result' | 'temporal_commitment' | 'general_empathy';

type ClaimVerdict = 'grounded' | 'stale_evidence' | 'unsupported_fact' | 'empathy_exempt';

type GroundingGateDecision = 'allow_speak' | 'hedge_and_speak' | 'repair_before_tts';

export interface EvidenceSpan {
  readonly evidenceId: string;
  readonly text: string;
  readonly sourceKind: 'memory' | 'tool' | 'calendar' | 'profile';
  readonly validFromMs: number;
  readonly validToMs: number | null;
  readonly confidence: number;
}

export interface SpokenClaimCandidate {
  readonly claimId: string;
  readonly text: string;
  readonly claimKind: ClaimKind;
  readonly citedEvidenceIds: readonly string[];
}

export interface GroundingPolicy {
  readonly minTokenOverlap: number;
  readonly minEvidenceConfidence: number;
  readonly maxUnsupportedBeforeRepair: number;
  readonly allowStaleMemoryHedge: boolean;
}

interface ClaimVerificationResult {
  readonly claimId: string;
  readonly verdict: ClaimVerdict;
  readonly bestEvidenceId: string | null;
  readonly overlapScore: number;
  readonly reasonCode:
    | 'EMPATHY_NO_CITATION_REQUIRED'
    | 'GROUNDED_IN_ACTIVE_EVIDENCE'
    | 'STALE_SUPERSEDED_EVIDENCE'
    | 'LOW_CONFIDENCE_EVIDENCE'
    | 'MISSING_OR_UNSUPPORTED_EVIDENCE';
}

export interface GroundingVerificationReport {
  readonly turnId: string;
  readonly evaluatedAtMs: number;
  readonly gateDecision: GroundingGateDecision;
  readonly groundedRate: number;
  readonly unsupportedCount: number;
  readonly staleCount: number;
  readonly results: readonly ClaimVerificationResult[];
  readonly repairDirective: string | null;
}

export const DEFAULT_GROUNDING_POLICY: GroundingPolicy = {
  minTokenOverlap: 0.35,
  minEvidenceConfidence: 0.55,
  maxUnsupportedBeforeRepair: 1,
  allowStaleMemoryHedge: true,
};

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'you',
  'your',
  'have',
  'from',
  'are',
  'was',
  'were',
  'will',
  'about',
  'just',
]);

function tokenizeMeaningful(text: string): ReadonlySet<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
  return new Set(tokens);
}

function tokenCoverage(
  claimTokens: ReadonlySet<string>,
  evidenceTokens: ReadonlySet<string>
): number {
  if (claimTokens.size === 0 || evidenceTokens.size === 0) return 0;
  let matched = 0;
  for (const token of claimTokens) {
    if (evidenceTokens.has(token)) matched += 1;
  }
  return Math.round((matched / claimTokens.size) * 10_000) / 10_000;
}

function selectBestEvidence(
  claim: SpokenClaimCandidate,
  evidenceById: ReadonlyMap<string, EvidenceSpan>,
  allEvidence: readonly EvidenceSpan[]
): { readonly span: EvidenceSpan | null; readonly overlap: number } {
  const claimTokens = tokenizeMeaningful(claim.text);
  const pool: EvidenceSpan[] = [];
  for (const id of claim.citedEvidenceIds) {
    const found = evidenceById.get(id);
    if (found) pool.push(found);
  }
  const candidates = pool.length > 0 ? pool : allEvidence;

  let bestSpan: EvidenceSpan | null = null;
  let bestOverlap = 0;
  for (const span of candidates) {
    const overlap = tokenCoverage(claimTokens, tokenizeMeaningful(span.text));
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestSpan = span;
    }
  }
  return { span: bestSpan, overlap: bestOverlap };
}

function verifySingleClaim(
  claim: SpokenClaimCandidate,
  evidenceById: ReadonlyMap<string, EvidenceSpan>,
  allEvidence: readonly EvidenceSpan[],
  nowMs: number,
  policy: GroundingPolicy
): ClaimVerificationResult {
  if (claim.claimKind === 'general_empathy') {
    return {
      claimId: claim.claimId,
      verdict: 'empathy_exempt',
      bestEvidenceId: null,
      overlapScore: 1,
      reasonCode: 'EMPATHY_NO_CITATION_REQUIRED',
    };
  }

  const { span, overlap } = selectBestEvidence(claim, evidenceById, allEvidence);
  if (!span || overlap < policy.minTokenOverlap) {
    return {
      claimId: claim.claimId,
      verdict: 'unsupported_fact',
      bestEvidenceId: span?.evidenceId ?? null,
      overlapScore: overlap,
      reasonCode: 'MISSING_OR_UNSUPPORTED_EVIDENCE',
    };
  }

  if (span.validToMs !== null && span.validToMs <= nowMs) {
    return {
      claimId: claim.claimId,
      verdict: 'stale_evidence',
      bestEvidenceId: span.evidenceId,
      overlapScore: overlap,
      reasonCode: 'STALE_SUPERSEDED_EVIDENCE',
    };
  }

  if (span.confidence < policy.minEvidenceConfidence) {
    return {
      claimId: claim.claimId,
      verdict: 'unsupported_fact',
      bestEvidenceId: span.evidenceId,
      overlapScore: overlap,
      reasonCode: 'LOW_CONFIDENCE_EVIDENCE',
    };
  }

  return {
    claimId: claim.claimId,
    verdict: 'grounded',
    bestEvidenceId: span.evidenceId,
    overlapScore: overlap,
    reasonCode: 'GROUNDED_IN_ACTIVE_EVIDENCE',
  };
}

function buildRepairDirective(
  gateDecision: GroundingGateDecision,
  unsupportedIds: readonly string[],
  staleIds: readonly string[]
): string | null {
  if (gateDecision === 'allow_speak') return null;
  if (gateDecision === 'hedge_and_speak') {
    return `Hedge or confirm stale fact claim(s): ${staleIds.join(', ')}.`;
  }
  const flagged = [...unsupportedIds, ...staleIds];
  return `Remove or verify ungrounded claim(s) before speaking: ${flagged.join(', ')}.`;
}

/**
 * Verifies all candidate spoken claims for a turn against active bi-temporal
 * evidence spans and emits a deterministic pre-TTS grounding verdict.
 */
export function verifyConversationalGrounding(input: {
  readonly turnId: string;
  readonly nowMs: number;
  readonly claims: readonly SpokenClaimCandidate[];
  readonly evidence: readonly EvidenceSpan[];
  readonly policy?: GroundingPolicy;
}): GroundingVerificationReport {
  const policy = input.policy ?? DEFAULT_GROUNDING_POLICY;
  const evidenceById = new Map<string, EvidenceSpan>(
    input.evidence.map((span) => [span.evidenceId, span])
  );

  const results = input.claims.map((claim) =>
    verifySingleClaim(claim, evidenceById, input.evidence, input.nowMs, policy)
  );

  const unsupportedIds = results
    .filter((r) => r.verdict === 'unsupported_fact')
    .map((r) => r.claimId);
  const staleIds = results.filter((r) => r.verdict === 'stale_evidence').map((r) => r.claimId);

  const factualTotal = results.filter((r) => r.verdict !== 'empathy_exempt').length;
  const groundedCount = results.filter((r) => r.verdict === 'grounded').length;
  const groundedRate =
    factualTotal === 0 ? 1 : Math.round((groundedCount / factualTotal) * 10_000) / 10_000;

  let gateDecision: GroundingGateDecision = 'allow_speak';
  if (unsupportedIds.length >= policy.maxUnsupportedBeforeRepair) {
    gateDecision = 'repair_before_tts';
  } else if (staleIds.length > 0) {
    gateDecision = policy.allowStaleMemoryHedge ? 'hedge_and_speak' : 'repair_before_tts';
  }

  return {
    turnId: input.turnId,
    evaluatedAtMs: input.nowMs,
    gateDecision,
    groundedRate,
    unsupportedCount: unsupportedIds.length,
    staleCount: staleIds.length,
    results,
    repairDirective: buildRepairDirective(gateDecision, unsupportedIds, staleIds),
  };
}
