/**
 * Turn-span provenance and DoubtMem write-time faithfulness rules (#1442 / R1 / R5).
 *
 * Pure domain module: zero Firestore or I/O imports. Every caller claim committed under
 * ONTOLOGY_CLAIM_V2 passes through evaluateWriteFaithfulness so ungrounded claims,
 * persona canon, callee third-party speech, and unconfirmed high-stakes attributes are
 * refused or quarantined before touching storage.
 *
 * @module memory/domain/provenance
 */
import { createHash } from 'crypto';

// prettier-ignore
const PROVENANCE_SPEAKERS = ['caller', 'persona', 'callee', 'external_source', 'system_inference'] as const;
export type ProvenanceSpeaker = (typeof PROVENANCE_SPEAKERS)[number];

// prettier-ignore
const PROVENANCE_SOURCE_KINDS = ['voice_turn', 'text_turn', 'app_correction', 'after_call_summary',
  'live_tool', 'onboarding', 'external_port', 'consolidation', 'backfill'] as const;
export type ProvenanceSourceKind = (typeof PROVENANCE_SOURCE_KINDS)[number];

const PROVENANCE_KINDS = ['evidence', 'claim'] as const;
export type ProvenanceKind = (typeof PROVENANCE_KINDS)[number];

const CONFIRMATION_STATES = ['not_required', 'pending_spoken_yes', 'confirmed_by_caller'] as const;
export type ConfirmationState = (typeof CONFIRMATION_STATES)[number];

export interface ProvenanceSpan {
  readonly speaker: ProvenanceSpeaker;
  readonly personaId: string | null;
  readonly sourceKind: ProvenanceSourceKind;
  readonly sessionId: string | null;
  readonly turnId: string | null;
  readonly utteredAt: string;
  readonly charSpan: readonly [number, number] | null;
  readonly quoteHash: string | null;
  readonly quotePreview: string | null;
  readonly externalUri: string | null;
  readonly kind: ProvenanceKind;
}

interface BuildProvenanceSpanInput {
  readonly speaker: ProvenanceSpeaker;
  readonly sourceKind: ProvenanceSourceKind;
  readonly utteredAt: string;
  readonly kind: ProvenanceKind;
  readonly personaId?: string | null;
  readonly sessionId?: string | null;
  readonly turnId?: string | null;
  readonly charSpan?: readonly [number, number] | null;
  readonly quote?: string | null;
  readonly quoteHash?: string | null;
  readonly quotePreview?: string | null;
  readonly externalUri?: string | null;
}

interface WriteFaithfulnessInput {
  readonly attribute: string;
  readonly value: string;
  readonly legacyProvenance: 'user_said' | 'inferred' | 'persona_canon';
  readonly span: ProvenanceSpan;
  readonly scope: readonly string[];
  readonly confirmationState: ConfirmationState;
  readonly nowIso: string;
  readonly action?: 'assert' | 'retract';
  readonly errandExpiresAt?: string | null;
}

export type DoubtMemDecision =
  | { readonly decision: 'reject'; readonly reason: 'persona' | 'ungrounded' }
  | {
      readonly decision: 'quarantine';
      readonly reason: 'callee_errand' | 'r5_pending_confirmation';
      readonly expiresAt: string | null;
      readonly confirmationState: ConfirmationState;
      readonly extraScope: readonly string[];
    }
  | { readonly decision: 'allow'; readonly confirmationState: ConfirmationState };

const QUOTE_PREVIEW_MAX_CHARS = 180;
const ERRAND_QUARANTINE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ERRAND_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SAFE_ID = /^[\w:.@+-]{1,200}$/;
const QUOTE_HASH = /^[a-f0-9]{16,64}$/;
const EXTERNAL_URI = /^[a-z][a-z0-9+.-]*:[^\s]{1,240}$/i;
const SPAN_KEYS = (
  'speaker personaId sourceKind sessionId turnId utteredAt charSpan quoteHash ' +
  'quotePreview externalUri kind'
).split(' ');

const isIsoTime = (x: unknown): x is string =>
  typeof x === 'string' && x.includes('T') && !Number.isNaN(Date.parse(x));
const orNull = (x: unknown, ok: (v: unknown) => boolean): boolean => x === null || ok(x);
const isSafeId = (x: unknown): x is string => typeof x === 'string' && SAFE_ID.test(x);

const isCharSpan = (x: unknown): x is readonly [number, number] =>
  Array.isArray(x) &&
  x.length === 2 &&
  Number.isInteger(x[0]) &&
  Number.isInteger(x[1]) &&
  (x[0] as number) >= 0 &&
  (x[1] as number) > (x[0] as number);

const normalizeQuote = (raw: string): string => raw.normalize('NFKC').replace(/\s+/g, ' ').trim();

function hashQuote(quote: string): string | null {
  const normalized = normalizeQuote(quote).toLowerCase();
  return normalized ? createHash('sha256').update(normalized).digest('hex').slice(0, 32) : null;
}

function formatQuotePreview(raw: string): string | null {
  const normalized = normalizeQuote(raw);
  return normalized ? normalized.slice(0, QUOTE_PREVIEW_MAX_CHARS) : null;
}

/** Constructs a normalized ProvenanceSpan, hashing raw quotes when provided. */
export function buildProvenanceSpan(input: BuildProvenanceSpanInput): ProvenanceSpan {
  const fromQuote = typeof input.quote === 'string' ? input.quote : null;
  const quoteHash = input.quoteHash ?? (fromQuote ? hashQuote(fromQuote) : null);
  const rawPreview = input.quotePreview ?? fromQuote;
  return {
    speaker: input.speaker,
    personaId: input.personaId ?? null,
    sourceKind: input.sourceKind,
    sessionId: input.sessionId ?? null,
    turnId: input.turnId ?? null,
    utteredAt: input.utteredAt,
    charSpan: input.charSpan ?? null,
    quoteHash,
    quotePreview: typeof rawPreview === 'string' ? formatQuotePreview(rawPreview) : null,
    externalUri: input.externalUri ?? null,
    kind: input.kind,
  };
}

function hasValidSpanPayload(o: Record<string, unknown>): boolean {
  return (
    orNull(o.charSpan, isCharSpan) &&
    orNull(o.quoteHash, (v) => typeof v === 'string' && QUOTE_HASH.test(v)) &&
    orNull(
      o.quotePreview,
      (v) => typeof v === 'string' && v.length >= 1 && v.length <= QUOTE_PREVIEW_MAX_CHARS
    ) &&
    orNull(o.externalUri, (v) => typeof v === 'string' && EXTERNAL_URI.test(v))
  );
}

/** Strict parser for stored or proposed ProvenanceSpan objects. */
export function isValidProvenanceSpan(data: unknown): data is ProvenanceSpan {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return false;
  const o = data as Record<string, unknown>;
  return (
    Object.keys(o).length === SPAN_KEYS.length &&
    Object.keys(o).every((k) => SPAN_KEYS.includes(k)) &&
    (PROVENANCE_SPEAKERS as readonly unknown[]).includes(o.speaker) &&
    orNull(o.personaId, isSafeId) &&
    (PROVENANCE_SOURCE_KINDS as readonly unknown[]).includes(o.sourceKind) &&
    orNull(o.sessionId, isSafeId) &&
    orNull(o.turnId, isSafeId) &&
    isIsoTime(o.utteredAt) &&
    (PROVENANCE_KINDS as readonly unknown[]).includes(o.kind) &&
    hasValidSpanPayload(o)
  );
}

export const isValidConfirmationState = (x: unknown): x is ConfirmationState =>
  (CONFIRMATION_STATES as readonly unknown[]).includes(x);

const V1_SOURCE_TO_KIND: Readonly<Record<string, ProvenanceSourceKind>> = {
  after_call: 'after_call_summary',
  live_tool: 'live_tool',
  onboarding: 'onboarding',
  manual: 'app_correction',
  deep_extraction: 'backfill',
  dynamic_facts: 'backfill',
  world_facts: 'backfill',
};

/** Upcasts v1 provenance honestly as kind: 'claim' (v1 stored no verbatim span/URI). */
export function upcastV1Provenance(
  provenance: 'user_said' | 'inferred',
  source: string,
  sourceEpisodeId: string | null,
  learnedAt: string
): ProvenanceSpan {
  return {
    speaker: provenance === 'user_said' ? 'caller' : 'system_inference',
    personaId: null,
    sourceKind: V1_SOURCE_TO_KIND[source] ?? 'backfill',
    sessionId: sourceEpisodeId,
    turnId: null,
    utteredAt: learnedAt,
    charSpan: null,
    quoteHash: null,
    quotePreview: null,
    externalUri: null,
    kind: 'claim',
  };
}

const HIGH_STAKES_MONEY =
  /[$€£¥]|\d|\b(?:debt|loan|mortgage|balance|account|credit|salary|income|owe|owes|owed|savings|401k|ira|tax)\b/i;
const ON_BEHALF_SCOPE = /^(?:on_behalf|errand|third_party)$/i;
const ON_BEHALF_ACTION = /\b(?:call|text|email|book|cancel|schedule|pay|transfer|send)\b/i;

function isHighStakesClaim(attribute: string, value: string, scope: readonly string[]): boolean {
  if (attribute === 'phone' || attribute === 'email_present') return true;
  if (attribute === 'money_note') return HIGH_STAKES_MONEY.test(value);
  if (attribute === 'commitment') {
    return scope.some((s) => ON_BEHALF_SCOPE.test(s)) || ON_BEHALF_ACTION.test(value);
  }
  return false;
}

function resolveErrandExpiry(nowIso: string, requested?: string | null): string {
  const nowMs = Date.parse(nowIso);
  if (requested && isIsoTime(requested)) {
    const reqMs = Date.parse(requested);
    if (reqMs > nowMs && reqMs <= nowMs + MAX_ERRAND_TTL_MS) return requested;
  }
  return new Date(nowMs + ERRAND_QUARANTINE_TTL_MS).toISOString();
}

function isEvidenceGrounded(span: ProvenanceSpan): boolean {
  if (span.kind !== 'evidence') return true;
  const hasUri = span.externalUri !== null;
  const hasSpan = span.quoteHash !== null && (span.turnId !== null || span.charSpan !== null);
  if (span.speaker === 'system_inference') return false;
  if (span.speaker === 'external_source') return hasUri;
  if (span.speaker === 'caller') return hasSpan || hasUri;
  return true;
}

/**
 * DoubtMem write-time faithfulness gate:
 * 1. Persona canon firewall (refuses persona_canon and speaker='persona').
 * 2. Callee-speech quarantine to errand TTL (forbids retract).
 * 3. Provenance-or-drop (#1442): rejects evidence lacking span or URI.
 * 4. R5 confirm-before-store on high-stakes attributes.
 */
export function evaluateWriteFaithfulness(input: WriteFaithfulnessInput): DoubtMemDecision {
  const { span, legacyProvenance, attribute, value, scope, confirmationState, nowIso, action } =
    input;
  if (legacyProvenance === 'persona_canon' || span.speaker === 'persona') {
    return { decision: 'reject', reason: 'persona' };
  }
  if (span.speaker === 'callee') {
    if (action === 'retract' || span.sessionId === null) {
      return { decision: 'reject', reason: 'ungrounded' };
    }
    const sessionTag = `session:${span.sessionId.replace(/[^\w.-]/g, '_').slice(0, 56)}`;
    return {
      decision: 'quarantine',
      reason: 'callee_errand',
      expiresAt: resolveErrandExpiry(nowIso, input.errandExpiresAt),
      confirmationState: 'pending_spoken_yes',
      extraScope: ['callee_errand', sessionTag],
    };
  }
  if (!isEvidenceGrounded(span)) return { decision: 'reject', reason: 'ungrounded' };
  const needsR5 =
    action !== 'retract' &&
    (isHighStakesClaim(attribute, value, scope) || confirmationState === 'pending_spoken_yes');
  if (needsR5) {
    const confirmed =
      confirmationState === 'confirmed_by_caller' || span.sourceKind === 'app_correction';
    return confirmed
      ? { decision: 'allow', confirmationState: 'confirmed_by_caller' }
      : {
          decision: 'quarantine',
          reason: 'r5_pending_confirmation',
          expiresAt: null,
          confirmationState: 'pending_spoken_yes',
          extraScope: [],
        };
  }
  return { decision: 'allow', confirmationState };
}
