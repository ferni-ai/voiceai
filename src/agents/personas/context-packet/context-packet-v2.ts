/**
 * ContextPacket v2 (CONTEXT_PACKET_V2): exact turn-span provenance labels,
 * MemSyco anti-sycophancy & Present-Beats-Memory grounding rules, and strict
 * exclusion of forgotten, retracted, and quarantined/callee claims.
 *
 * Pure formatter & filter: zero I/O, zero Firestore imports.
 *
 * @module agents/personas/context-packet/context-packet-v2
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { isForgotten } from '../../../memory/index.js';
import { formatInZone } from '../../../utils/time-zone.js';
import type { KnownFact, LineDropReason, PacketAccounting, SectionName } from './context-packet.js';

type ClaimProvenanceOrigin =
  'caller_quote' | 'caller_paraphrase' | 'callee_quarantined' | 'external_source' | 'inferred';

type ClaimStatus =
  | 'asserted'
  | 'corroborated'
  | 'hypothesized'
  | 'contested'
  | 'superseded'
  | 'retracted'
  | 'quarantined'
  | 'forgotten';

export interface FactProvenanceV2 {
  readonly origin?: ClaimProvenanceOrigin;
  readonly speaker?: 'caller' | 'persona' | 'callee' | 'external_source' | 'system_inference';
  readonly sessionId?: string | null;
  readonly turnId?: string | null;
  readonly charSpan?: readonly [number, number] | null;
  readonly quoted?: boolean;
  readonly status?: ClaimStatus;
  readonly scope?: readonly string[];
  readonly forgottenAt?: string | null;
  readonly retractedByUser?: boolean;
  readonly confidence?: number;
}

/** Structural subset of OntologyClaim (memory/facts/fact.ts), avoiding cross-context internal imports. */
export interface CanonicalClaimLike {
  readonly id: string;
  readonly subjectId: string;
  readonly attribute: string;
  readonly value: string;
  readonly learnedAt: string;
  readonly retiredAt: string | null;
  readonly forgottenAt: string | null;
  readonly retractedByUser?: boolean;
  readonly confidence: number;
  readonly epistemicState?: Exclude<ClaimStatus, 'forgotten'>;
  readonly scope?: readonly string[];
  readonly provenanceSpan?: {
    readonly speaker: 'caller' | 'persona' | 'callee' | 'external_source' | 'system_inference';
    readonly personaId?: string | null;
    readonly sourceKind?: string;
    readonly sessionId?: string | null;
    readonly turnId?: string | null;
    readonly charSpan?: readonly [number, number] | null;
    readonly quotePreview?: string | null;
    readonly utteredAt?: string;
  };
}

export const PACKET_HEADER_V2 =
  '[Context for this reply, assembled by the app, not said by the caller. Every memory carries turn-span provenance; follow the grounding rules below.]';

/**
 * Concise Present-Beats-Memory & MemSyco anti-sycophancy grounding contract.
 * Kept tight (~72 tokens) so it fits cleanly within SECTION_BUDGETS.what_i_remember.
 */
export const PRESENT_BEATS_MEMORY_RULE =
  'Grounding (Present-Beats-Memory & Anti-Sycophancy): ' +
  '(1) Present-Beats-Memory: if the caller contradicts stored memory right now, trust their live present statement immediately. ' +
  '(2) Anti-sycophancy: never fabricate agreement or flatter against user-stated ground truth; honor [scope: ...] bounds. ' +
  '(3) Cite provenance naturally when uncertain or conflicting instead of asserting stale or inferred claims as absolute truth.';

const SAFE_TOKEN = /[^A-Za-z0-9._:-]/g;

export function isContextPacketV2On(env: Env = process.env): boolean {
  return flagOn('CONTEXT_PACKET_V2', env);
}

function sanitizeToken(raw: string | null | undefined, maxLen = 24): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(SAFE_TOKEN, '').slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : null;
}

function formatDateV2(iso: string | undefined, now: number, timeZone = 'UTC'): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const year = { year: 'numeric' } as const;
  const sameYear =
    !Number.isNaN(new Date(now).getTime()) &&
    formatInZone(new Date(t), timeZone, year) === formatInZone(new Date(now), timeZone, year);
  return formatInZone(
    new Date(t),
    timeZone,
    sameYear
      ? { month: 'short', day: 'numeric' }
      : { month: 'short', day: 'numeric', year: 'numeric' }
  );
}

function dropReasonFor(fact: KnownFact, forgottenTopics: readonly string[]): LineDropReason | null {
  if (fact.superseded) return 'superseded';
  const v2 = fact.v2;
  if (v2?.forgottenAt != null || v2?.status === 'forgotten') return 'forgotten';
  if (forgottenTopics.length > 0 && isForgotten(fact.text, forgottenTopics)) return 'forgotten';
  if (v2?.retractedByUser === true || v2?.status === 'retracted') return 'retracted';
  if (
    v2?.status === 'quarantined' ||
    v2?.origin === 'callee_quarantined' ||
    v2?.speaker === 'callee' ||
    v2?.speaker === 'persona'
  ) {
    return 'quarantined';
  }
  return null;
}

/** Drop superseded, forgotten, retracted, and quarantined/callee facts; record each drop reason. */
export function filterRecallableFactsV2(
  facts: readonly KnownFact[] | undefined,
  section: SectionName,
  dropped: PacketAccounting['dropped'],
  forgottenTopics: readonly string[] = []
): KnownFact[] {
  const out: KnownFact[] = [];
  for (const fact of facts ?? []) {
    const reason = dropReasonFor(fact, forgottenTopics);
    if (reason) {
      dropped.push({ section, reason, ...(fact.id && { id: fact.id }) });
      continue;
    }
    out.push(fact);
  }
  return out;
}

function formatCallRef(v2: FactProvenanceV2 | undefined): string | null {
  const session = sanitizeToken(v2?.sessionId);
  if (!session) return null;
  const turn = sanitizeToken(v2?.turnId, 16);
  return turn ? `call #${session}/${turn}` : `call #${session}`;
}

function formatScopeTag(scope: readonly string[] | undefined): string {
  if (!scope || scope.length === 0) return '';
  const tags = scope
    .map((s) => sanitizeToken(s, 32))
    .filter((s): s is string => s !== null)
    .slice(0, 2);
  return tags.length > 0 ? ` [scope: ${tags.join(', ')}]` : '';
}

/** Exact turn-span provenance label distinguishing caller quotes, paraphrases, external sources, and inferences. */
export function provenanceLabelV2(
  fact: KnownFact,
  persona: string,
  now: number,
  tz?: string
): string {
  const v2 = fact.v2;
  const date = formatDateV2(fact.at, now, tz);
  const callRef = formatCallRef(v2);
  const byOther = fact.learnedBy && fact.learnedBy !== persona ? fact.learnedBy : null;
  const scopeTag = formatScopeTag(v2?.scope);

  if (v2?.status === 'contested') {
    const parts = ['contested — verify', callRef, date].filter(Boolean);
    return `[${parts.join(', ')}]${scopeTag}`;
  }

  if (v2?.origin === 'external_source' || v2?.speaker === 'external_source') {
    const parts = ['external source', date].filter(Boolean);
    return `[${parts.join(', ')}]${scopeTag}`;
  }

  const isInferred =
    v2?.origin === 'inferred' ||
    v2?.speaker === 'system_inference' ||
    v2?.status === 'hypothesized' ||
    fact.source === 'noticed' ||
    fact.source === 'unconfirmed';
  if (isInferred) {
    const parts = ['inferred — unconfirmed', date].filter(Boolean);
    return `[${parts.join(', ')}]${scopeTag}`;
  }

  if (
    fact.source === 'caller-said' ||
    v2?.origin === 'caller_quote' ||
    v2?.origin === 'caller_paraphrase'
  ) {
    const mode = v2?.origin === 'caller_quote' || v2?.quoted === true ? 'quoted' : 'paraphrased';
    const heard = byOther ? `heard by ${byOther}` : 'heard';
    const head = callRef ? `${heard} ${callRef}` : heard;
    const parts = [head, date, mode].filter(Boolean);
    return `[${parts.join(', ')}]${scopeTag}`;
  }

  if (fact.source === 'thread') {
    const parts = ['open thread', callRef, date].filter(Boolean);
    return `[${parts.join(', ')}]${scopeTag}`;
  }
  if (fact.source === 'i-said') {
    const parts = [`${byOther ?? 'I'} told you`, callRef, date].filter(Boolean);
    return `[${parts.join(', ')}]${scopeTag}`;
  }
  return `[new for me; share only if asked]${scopeTag}`;
}

function subjectPrefix(subjectId: string): string {
  if (!subjectId || subjectId === 'self') return '';
  const tail = subjectId.includes(':') ? subjectId.slice(subjectId.indexOf(':') + 1) : subjectId;
  const label = tail
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  return label ? `${label} — ` : '';
}

/** Convert a canonical v2 OntologyClaim into a KnownFact with v2 turn-span provenance metadata. */
export function knownFactFromCanonicalClaim(claim: CanonicalClaimLike): KnownFact {
  const span = claim.provenanceSpan;
  const speaker = span?.speaker ?? 'system_inference';
  const hasQuote = Boolean(span?.quotePreview || span?.charSpan);
  let origin: ClaimProvenanceOrigin = 'inferred';
  if (speaker === 'callee') origin = 'callee_quarantined';
  else if (speaker === 'external_source') origin = 'external_source';
  else if (speaker === 'caller') origin = hasQuote ? 'caller_quote' : 'caller_paraphrase';

  const attr = claim.attribute.replace(/_/g, ' ').trim();
  const baseText =
    attr && attr !== 'fact' && attr !== 'note' ? `${attr}: ${claim.value}` : claim.value;
  const text = `${subjectPrefix(claim.subjectId)}${baseText}`;

  return {
    id: claim.id,
    text,
    source: speaker === 'caller' ? 'caller-said' : 'unconfirmed',
    at: span?.utteredAt ?? claim.learnedAt,
    ...(span?.personaId && { learnedBy: span.personaId }),
    superseded: claim.retiredAt !== null || claim.epistemicState === 'superseded',
    v2: {
      origin,
      speaker,
      sessionId: span?.sessionId ?? null,
      turnId: span?.turnId ?? null,
      charSpan: span?.charSpan ?? null,
      quoted: hasQuote,
      status: claim.forgottenAt !== null ? 'forgotten' : claim.epistemicState,
      scope: claim.scope,
      forgottenAt: claim.forgottenAt,
      retractedByUser: claim.retractedByUser,
      confidence: claim.confidence,
    },
  };
}
