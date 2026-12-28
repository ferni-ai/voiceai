/**
 * Canonical bogle_users/{uid}/facts recall reader (MEMORY_ONE_STORE: off | shadow | on).
 *
 * Pure domain/logic reader with zero Firestore imports: accepts already-fetched raw fact
 * documents from RecallStore.canonicalFacts, parses them through toClaim (upcasting v1
 * Fact documents to OntologyClaim), enforces epistemic/temporal/forgotten guards, and
 * emits strictly zero-PII parity metrics in shadow mode (counts, overlap ratios, latency).
 *
 * @module memory/recall/one-store-reader
 */
import { flagModeOf, flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { factText, isForgotten } from '../domain/forgotten.js';
import { subjectWords } from '../domain/subject-id.js';
import { toClaim, type OntologyClaim } from '../facts/fact.js';
import { isCurrent } from '../facts/facts-store.js';
import { validityFields } from './fact-validity-recall.js';
import type { RecallFact } from './session-recall.js';

const log = createLogger({ module: 'memory-one-store-reader' });

/** Facts the extractor itself marked below this are left out of recall, in either store. */
export const MIN_RECALL_CONFIDENCE = 0.4;
const MAX_CANONICAL_FACTS = 300;
/** ONE_STORE_WHOLE_RECALL: every current claim a person is likely to have. */
export const WHOLE_STORE_FACTS = 2000;

/** True when one-store recall reads the whole store (ONE_STORE_WHOLE_RECALL). */
export function oneStoreWholeRecallOn(env: Env = process.env): boolean {
  return flagOn('ONE_STORE_WHOLE_RECALL', env);
}
const SELF_ENTITY = /^(speaker|user|me|self)$/i;
const OTHER_KV = /^([a-z0-9 _-]{1,40}):\s+(.+)$/i;

export interface RawCanonicalFactDoc {
  readonly id: string;
  readonly data: Record<string, unknown>;
}

export interface CanonicalRecallOptions {
  readonly env?: Env;
  readonly nowMs?: number;
  readonly includeSuperseded?: boolean;
  readonly maxFacts?: number;
}

export interface CanonicalRecallReadResult {
  readonly facts: RecallFact[];
  readonly skippedMalformedCount: number;
  readonly excludedInactiveCount: number;
  readonly excludedForgottenCount: number;
}

export interface ShadowParityMetrics {
  readonly event: 'MEMORY_ONE_STORE_SHADOW';
  readonly legacyCount: number;
  readonly canonicalCount: number;
  readonly overlapCount: number;
  readonly overlapRatio: number;
  readonly jaccardRatio: number;
  readonly legacyOnlyCount: number;
  readonly canonicalOnlyCount: number;
  readonly skippedMalformedCount: number;
  readonly excludedInactiveCount: number;
  readonly excludedForgottenCount: number;
  readonly latencyMs: number;
}

/** Resolved mode of MEMORY_ONE_STORE ('off' | 'shadow' | 'on', default 'off'). */
export function memoryOneStoreMode(env: Env = process.env): 'off' | 'shadow' | 'on' {
  return flagModeOf('MEMORY_ONE_STORE', env);
}

/** Formats a canonical subjectId ('self', 'person:sam-rivera') as a recall entity name. */
function subjectIdToEntity(subjectId: string): string {
  if (subjectId === 'self') return 'User';
  return subjectWords(subjectId) || 'User';
}

/**
 * True when an OntologyClaim is eligible for live session recall: never forgotten,
 * quarantined, or retracted; active (isCurrent) or validTo strictly in the future
 * unless includeSuperseded is explicitly requested.
 */
function isClaimRecallable(
  claim: OntologyClaim,
  nowMs: number = Date.now(),
  includeSuperseded = false
): boolean {
  if (claim.forgottenAt !== null) return false;
  if (claim.retractedByUser) return false;
  if (claim.epistemicState === 'quarantined' || claim.epistemicState === 'retracted') {
    return false;
  }
  if (!includeSuperseded) {
    if (claim.epistemicState === 'superseded' || claim.retiredAt !== null) return false;
    if (claim.validTo !== null) {
      const endMs = Date.parse(claim.validTo);
      if (!Number.isFinite(endMs) || endMs <= nowMs) return false;
    } else if (!isCurrent(claim)) {
      return false;
    }
  }
  return true;
}

/** Maps a canonical OntologyClaim to the session recall RecallFact shape. */
function claimToRecallFact(claim: OntologyClaim, env: Env = process.env): RecallFact {
  const entity = subjectIdToEntity(claim.subjectId);
  let key: string = claim.attribute;
  let { value } = claim;
  // ONE_STORE_FIDELITY: "you said" and events read as they do from dynamic_facts
  const fidelity = flagOn('ONE_STORE_FIDELITY', env);
  const isEvent = fidelity && claim.attribute === 'event_state';
  if (claim.attribute === 'other' || isEvent) {
    const match = OTHER_KV.exec(claim.value);
    if (match) {
      key = match[1].trim().replace(/\s+/g, '_');
      value = match[2].trim();
    }
  }
  const validity = validityFields(
    {
      ...(claim.validFrom !== null ? { validAt: claim.validFrom } : {}),
      ...(claim.validTo !== null ? { invalidAt: claim.validTo } : {}),
    },
    env
  );
  const theirWords = fidelity && claim.provenance === 'user_said';
  // History (ONE_STORE_FIDELITY): closed whatever MEMORY_VALIDITY says, so only a turn about
  // the past recalls it ("where did I use to work?"), and always as something that ended
  const ended = claim.retiredAt ?? (fidelity ? claim.validTo : null);
  return {
    entity,
    key,
    value,
    confidence: claim.confidence,
    extractedAt: claim.learnedAt,
    ...(isEvent ? { factType: 'event' } : {}),
    ...(ended !== null ? { supersededAt: ended } : {}),
    ...(theirWords ? { inTheirWords: true as const } : {}),
    ...validity,
    ...(fidelity && ended !== null ? { invalidAt: claim.validTo ?? ended } : {}),
  };
}

/** Parses and filters canonical bogle_users/{uid}/facts documents for session recall. */
export function readCanonicalRecallFacts(
  docs: readonly RawCanonicalFactDoc[],
  forgotten: readonly string[],
  opts: CanonicalRecallOptions = {}
): CanonicalRecallReadResult {
  const env = opts.env ?? process.env;
  const nowMs = opts.nowMs ?? Date.now();
  const includeSuperseded = opts.includeSuperseded ?? flagOn('ONE_STORE_FIDELITY', env);

  let skippedMalformedCount = 0;
  let excludedInactiveCount = 0;
  let excludedForgottenCount = 0;
  const claims: OntologyClaim[] = [];

  for (const raw of docs) {
    const claim = toClaim(raw.id, raw.data);
    if (!claim) {
      skippedMalformedCount++;
      continue;
    }
    if (!isClaimRecallable(claim, nowMs, includeSuperseded)) {
      excludedInactiveCount++;
      continue;
    }
    if (claim.confidence < MIN_RECALL_CONFIDENCE) {
      excludedInactiveCount++;
      continue;
    }
    const entity = subjectIdToEntity(claim.subjectId);
    const text = factText({ entityName: entity, attribute: claim.attribute, value: claim.value });
    const quote = claim.provenanceSpan.quotePreview ?? '';
    if (isForgotten(text, forgotten) || (quote && isForgotten(quote, forgotten))) {
      excludedForgottenCount++;
      continue;
    }
    claims.push(claim);
  }

  // ONE_STORE_WHOLE_RECALL: newest learned first, as dynamic_facts orders by extractedAt; a
  // re-confirm (a backfill's duplicate) no longer moves an old fact ahead of a new one
  const whole = oneStoreWholeRecallOn(env);
  const at = (c: OntologyClaim): string => (whole ? c.learnedAt : c.lastConfirmedAt);
  // What is true now comes first, so history never takes a current fact's place under the cap
  const isPast = (c: OntologyClaim): number => (isClaimRecallable(c, nowMs) ? 0 : 1);
  claims.sort((a, b) => isPast(a) - isPast(b) || at(b).localeCompare(at(a)));
  const cap = opts.maxFacts ?? (whole ? WHOLE_STORE_FACTS : MAX_CANONICAL_FACTS);
  const facts = claims.slice(0, cap).map((c) => claimToRecallFact(c, env));
  return {
    facts,
    skippedMalformedCount,
    excludedInactiveCount,
    excludedForgottenCount,
  };
}

function paritySignature(f: Pick<RecallFact, 'entity' | 'value'>): string {
  const e = f.entity.trim();
  const normEntity = SELF_ENTITY.test(e) ? 'self' : e.toLowerCase().replace(/\s+/g, ' ');
  const normValue = f.value.trim().toLowerCase().replace(/\s+/g, ' ');
  return `${normEntity}\u0000${normValue}`;
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

/** Computes strictly zero-PII parity metrics between legacy and canonical recall sets. */
function computeShadowParityMetrics(
  legacyFacts: readonly RecallFact[],
  canonical: CanonicalRecallReadResult,
  latencyMs: number
): ShadowParityMetrics {
  const legacySet = new Set(legacyFacts.map(paritySignature));
  const canonicalSet = new Set(canonical.facts.map(paritySignature));
  let overlapCount = 0;
  for (const sig of legacySet) {
    if (canonicalSet.has(sig)) overlapCount++;
  }
  const legacyCount = legacySet.size;
  const canonicalCount = canonicalSet.size;
  const unionCount = legacyCount + canonicalCount - overlapCount;
  const overlapRatio =
    legacyCount === 0 ? (canonicalCount === 0 ? 1 : 0) : round3(overlapCount / legacyCount);
  const jaccardRatio = unionCount === 0 ? 1 : round3(overlapCount / unionCount);

  return {
    event: 'MEMORY_ONE_STORE_SHADOW',
    legacyCount,
    canonicalCount,
    overlapCount,
    overlapRatio,
    jaccardRatio,
    legacyOnlyCount: legacyCount - overlapCount,
    canonicalOnlyCount: canonicalCount - overlapCount,
    skippedMalformedCount: canonical.skippedMalformedCount,
    excludedInactiveCount: canonical.excludedInactiveCount,
    excludedForgottenCount: canonical.excludedForgottenCount,
    latencyMs: Math.max(0, Math.round(latencyMs)),
  };
}

/**
 * Eagerly starts a shadow canonical read and attaches an immediate rejection handler so a
 * fast-rejecting store cannot emit an unhandledRejection while sibling reads are pending.
 */
export function startShadowCanonicalRead(
  load: () => Promise<readonly RawCanonicalFactDoc[]>
): () => Promise<readonly RawCanonicalFactDoc[]> {
  const settled = load().then(
    (docs) => ({ ok: true as const, docs }),
    (error: unknown) => ({ ok: false as const, error })
  );
  return async () => {
    const res = await settled;
    if (!res.ok) throw res.error;
    return res.docs;
  };
}

/**
 * Runs canonical recall in shadow mode alongside legacy recall and logs zero-PII parity
 * metrics only. Never throws and never alters the legacy snapshot returned to the caller.
 */
export async function runShadowCanonicalRead(
  legacyFacts: readonly RecallFact[],
  loadCanonical: () => Promise<readonly RawCanonicalFactDoc[]>,
  forgotten: readonly string[],
  env: Env = process.env,
  nowMs?: number
): Promise<ShadowParityMetrics | null> {
  const startedAt = Date.now();
  try {
    const docs = await loadCanonical();
    const canonical = readCanonicalRecallFacts(docs, forgotten, { env, nowMs });
    const metrics = computeShadowParityMetrics(legacyFacts, canonical, Date.now() - startedAt);
    log.info(metrics, 'MEMORY_ONE_STORE shadow parity');
    return metrics;
  } catch (error) {
    const errorName = error instanceof Error ? error.name : 'unknown';
    log.warn(
      {
        event: 'MEMORY_ONE_STORE_SHADOW_ERROR',
        latencyMs: Math.max(0, Date.now() - startedAt),
        errorName,
      },
      'MEMORY_ONE_STORE shadow read failed'
    );
    return null;
  }
}
