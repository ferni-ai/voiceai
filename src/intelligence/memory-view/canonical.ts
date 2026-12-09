/**
 * Canonical MEMORY_VIEW cutover (MEMORY_VIEW_CANONICAL): maps canonical v2
 * OntologyClaim records and typed prediction items into KnownView with exact
 * provenance metadata (origin, confidence, validFrom/validTo, evidenceSpan, status).
 *
 * Pure domain module: zero Firestore imports, zero load-time cycles.
 *
 * @module intelligence/memory-view/canonical
 */

import { isForgotten } from '../../memory/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { KnownItem, KnownView } from './known.js';

const log = createLogger({ module: 'CanonicalMemoryView' });

type KnownProvenanceOrigin =
  'user_confirmed' | 'caller_said' | 'external_source' | 'inferred' | 'callee_quarantined';

type KnownClaimStatus =
  | 'confirmed'
  | 'asserted'
  | 'corroborated'
  | 'hypothesized'
  | 'contested'
  | 'superseded'
  | 'retracted'
  | 'quarantined';

interface KnownEvidenceSpan {
  readonly speaker: string;
  readonly sessionId?: string | null;
  readonly turnId?: string | null;
  readonly charSpan?: readonly [number, number] | null;
  readonly quoteHash?: string | null;
  readonly quotePreview?: string | null;
  readonly externalUri?: string | null;
  readonly utteredAt: string;
  readonly kind: 'evidence' | 'claim';
}

export interface KnownProvenanceMetadata {
  readonly origin: KnownProvenanceOrigin;
  readonly confidence: number;
  readonly validFrom: string | null;
  readonly validTo: string | null;
  readonly evidenceSpan: KnownEvidenceSpan | null;
  readonly status: KnownClaimStatus;
  readonly scope?: readonly string[];
  readonly attribute?: string;
  readonly predictionKind?: 'anticipation' | 'risk' | 'opportunity' | 'prediction';
  readonly horizon?: string;
}

/** Structural shape of canonical v2 OntologyClaim (memory/facts/fact.ts). */
export interface CanonicalClaimRecord {
  readonly id: string;
  readonly subjectId: string;
  readonly attribute: string;
  readonly value: string;
  readonly validFrom: string | null;
  readonly validTo: string | null;
  readonly learnedAt: string;
  readonly retiredAt: string | null;
  readonly forgottenAt: string | null;
  readonly confidence: number;
  readonly epistemicState: Exclude<KnownClaimStatus, 'confirmed'>;
  readonly confirmationState: 'not_required' | 'pending_spoken_yes' | 'confirmed_by_caller';
  readonly retractedByUser: boolean;
  readonly scope: readonly string[];
  readonly belief: {
    readonly mean: number;
    readonly variance: number;
    readonly observationCount: number;
    readonly calibrationBucket: string;
  };
  readonly provenanceSpan: KnownEvidenceSpan;
}

/** Structural shape of typed OntologyPrediction records. */
export interface CanonicalPredictionRecord {
  readonly id: string;
  readonly kind: 'anticipation' | 'risk' | 'opportunity' | 'prediction';
  readonly horizon: string;
  readonly summary: string;
  readonly probability: number;
  readonly status: 'active' | 'surfaced_in_call' | 'confirmed' | 'dismissed_by_user' | 'expired';
  readonly evaluationWindow?: { readonly startAt: string; readonly endAt: string };
  readonly createdAt: string;
  readonly forgottenAt: string | null;
}

export interface CanonicalKnownParts {
  readonly claims: readonly CanonicalClaimRecord[];
  readonly predictions: readonly CanonicalPredictionRecord[];
  readonly extraReadsYou?: readonly KnownItem[];
  readonly thinkingAbout?: readonly KnownItem[];
  readonly forgotten: readonly string[];
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,200}$/;
const PREFERENCE =
  /\b(?:like|likes|love|loves|prefer|prefers|favou?rite|enjoy|enjoys|hate|hates)\b/i;

function subjectLabel(subjectId: string): string | undefined {
  if (!subjectId || subjectId === 'self') return undefined;
  const tail = subjectId.includes(':') ? subjectId.slice(subjectId.indexOf(':') + 1) : subjectId;
  const label = tail
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  return label || undefined;
}

function originOf(claim: CanonicalClaimRecord): KnownProvenanceOrigin {
  if (
    claim.confirmationState === 'confirmed_by_caller' ||
    claim.belief.calibrationBucket === 'direct_confirmed'
  ) {
    return 'user_confirmed';
  }
  const speaker = claim.provenanceSpan.speaker;
  if (speaker === 'caller') return 'caller_said';
  if (speaker === 'external_source') return 'external_source';
  if (speaker === 'callee') return 'callee_quarantined';
  return 'inferred';
}

function isClaimVisible(claim: CanonicalClaimRecord, nowMs: number): boolean {
  if (!SAFE_ID.test(claim.id)) return false;
  if (claim.forgottenAt !== null) return false;
  if (claim.retractedByUser || claim.epistemicState === 'retracted') return false;
  if (claim.epistemicState === 'quarantined' || claim.provenanceSpan.speaker === 'callee') {
    return false;
  }
  if (claim.epistemicState === 'superseded' || claim.retiredAt !== null) return false;
  if (claim.validTo !== null) {
    const end = Date.parse(claim.validTo);
    if (!Number.isNaN(end) && end <= nowMs) return false;
  }
  return true;
}

function itemFromClaim(
  claim: CanonicalClaimRecord,
  kept: (text: string) => boolean
): KnownItem | null {
  const about = subjectLabel(claim.subjectId);
  const attr = claim.attribute.replace(/_/g, ' ').trim();
  const text = attr && attr !== 'fact' && attr !== 'note' ? `${attr}: ${claim.value}` : claim.value;
  if (!kept(`${about ?? ''} ${claim.attribute} ${claim.value}`)) return null;

  const origin = originOf(claim);
  const status: KnownClaimStatus =
    claim.confirmationState === 'confirmed_by_caller' ? 'confirmed' : claim.epistemicState;
  const rawQuote = claim.provenanceSpan.quotePreview;
  const safeQuote = rawQuote && kept(rawQuote) ? rawQuote : null;
  const evidenceSpan: KnownEvidenceSpan = { ...claim.provenanceSpan, quotePreview: safeQuote };

  return {
    id: claim.id,
    kind: 'claim',
    text,
    ...(about && { about }),
    source: origin === 'inferred' ? 'noticed' : 'told',
    ...(safeQuote && { quote: safeQuote }),
    at: claim.provenanceSpan.utteredAt || claim.learnedAt,
    ...(origin === 'user_confirmed' && { fromYou: true }),
    provenance: {
      origin,
      confidence: claim.confidence,
      validFrom: claim.validFrom,
      validTo: claim.validTo,
      evidenceSpan,
      status,
      ...(claim.scope.length > 0 && { scope: claim.scope }),
      attribute: claim.attribute,
    },
  };
}

function itemFromPrediction(
  prediction: CanonicalPredictionRecord,
  kept: (text: string) => boolean
): KnownItem | null {
  if (!SAFE_ID.test(prediction.id) || prediction.forgottenAt !== null) return null;
  if (
    prediction.status !== 'active' &&
    prediction.status !== 'surfaced_in_call' &&
    prediction.status !== 'confirmed'
  ) {
    return null;
  }
  if (!kept(prediction.summary)) return null;
  return {
    id: prediction.id,
    kind: 'prediction',
    text: prediction.summary,
    source: 'noticed',
    at: prediction.createdAt,
    ...(prediction.status === 'confirmed' && { fromYou: true }),
    provenance: {
      origin: prediction.status === 'confirmed' ? 'user_confirmed' : 'inferred',
      confidence: prediction.probability,
      validFrom: prediction.evaluationWindow?.startAt ?? prediction.createdAt,
      validTo: prediction.evaluationWindow?.endAt ?? null,
      evidenceSpan: null,
      status: prediction.status === 'confirmed' ? 'confirmed' : 'hypothesized',
      predictionKind: prediction.kind,
      horizon: prediction.horizon,
    },
  };
}

function fileClaim(view: KnownView, item: KnownItem): void {
  const attr = item.provenance?.attribute;
  if (item.about !== undefined) view.people.push(item);
  else if (attr === 'birthday' || attr === 'event_state') view.dates.push(item);
  else if (attr === 'preference' || PREFERENCE.test(item.text)) view.preferences.push(item);
  else if (attr === 'coping_pattern' || attr === 'sensitivity') view.readsYou.push(item);
  else view.lifeNow.push(item);
}

/** Build a canonical KnownView from OntologyClaim v2 + typed prediction items. */
export function buildCanonicalKnownView(
  parts: CanonicalKnownParts,
  now: Date,
  withPondering: boolean
): KnownView {
  const view: KnownView = {
    people: [],
    lifeNow: [],
    dates: [],
    preferences: [],
    readsYou: [],
    predictions: [],
  };
  const kept = (text: string): boolean => !isForgotten(text, parts.forgotten);
  const nowMs = now.getTime();
  let keptClaims = 0;

  for (const claim of parts.claims) {
    if (!isClaimVisible(claim, nowMs)) continue;
    const item = itemFromClaim(claim, kept);
    if (!item) continue;
    fileClaim(view, item);
    keptClaims++;
  }

  for (const prediction of parts.predictions) {
    const item = itemFromPrediction(prediction, kept);
    if (item) view.predictions!.push(item);
  }

  if (parts.extraReadsYou?.length) view.readsYou.push(...parts.extraReadsYou);
  if (withPondering) view.thinkingAbout = [...(parts.thinkingAbout ?? [])];

  log.info(
    {
      claimsIn: parts.claims.length,
      claimsKept: keptClaims,
      predictionsKept: view.predictions!.length,
      forgottenTopics: parts.forgotten.length,
    },
    'Built canonical memory view'
  );
  return view;
}
