/**
 * Wave-2 canonical fact (bogle_users/{uid}/facts) read and mapping helpers
 * for known-store.ts and memory-control-store.ts.
 *
 * @module memory/storage/canonical-fact-read
 */
import { toClaim } from '../facts/fact.js';
import { isCurrent } from '../facts/facts-store.js';
import { isForgotten } from '../recall/forget.js';

export const CANONICAL_SCAN_LIMIT = 500;
const MIN_CANONICAL_CONFIDENCE = 0.4;
const SELF_ENTITY = /^(?:speaker|user|me|self)$/i;
export const OTHER_KV = /^([a-z0-9 _-]{1,40}):\s+(.+)$/i;

export interface CanonicalKnownFact {
  id: string;
  subject: string;
  detail: string;
  learnedAt?: string;
  fromYou?: boolean;
}

function subjectIdToEntityName(subjectId: string): string {
  if (subjectId === 'self') return 'User';
  const raw = subjectId.replace(/^\w+:/, '').replace(/[-_]+/g, ' ').trim();
  if (!raw) return 'User';
  return raw.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function canonicalKnownSubject(subjectId: string): string {
  if (subjectId === 'self') return 'you';
  const raw = subjectId.replace(/^\w+:/, '').replace(/[-_]+/g, ' ').trim();
  if (!raw || SELF_ENTITY.test(raw)) return 'you';
  return raw.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function canonicalKnownDetail(attribute: string, value: string): string {
  const trimmed = value.trim();
  if (attribute === 'other') {
    const match = OTHER_KV.exec(trimmed);
    if (match) return `${match[1].trim().replace(/_/g, ' ')}: ${match[2].trim()}`;
    return trimmed;
  }
  const k = attribute.replace(/_/g, ' ').trim();
  return k ? `${k}: ${trimmed}` : trimmed;
}

export function normalizeSubjectKey(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s || SELF_ENTITY.test(s)) return 'self';
  return s.replace(/^\w+:/, '').replace(/[-_]+/g, ' ').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function splitCanonicalAttributeValue(
  attribute: string,
  value: string
): { key: string; value: string } {
  if (attribute === 'other') {
    const match = OTHER_KV.exec(value);
    if (match) {
      return { key: match[1].trim().replace(/\s+/g, '_'), value: match[2].trim() };
    }
    return { key: '', value: value.trim() };
  }
  return { key: attribute, value: value.trim() };
}

function isInactiveUnversioned(raw: Record<string, unknown>, nowMs: number): boolean {
  if (
    typeof raw.forgottenAt === 'string' ||
    typeof raw.retiredAt === 'string' ||
    typeof raw.supersededBy === 'string' ||
    typeof raw.supersededAt === 'string' ||
    raw.retractedByUser === true ||
    raw.epistemicState === 'superseded' ||
    raw.epistemicState === 'retracted' ||
    raw.epistemicState === 'quarantined'
  ) {
    return true;
  }
  if (typeof raw.validTo === 'string') {
    const endMs = Date.parse(raw.validTo);
    if (!Number.isFinite(endMs) || endMs <= nowMs) return true;
  }
  return false;
}

function toCanonicalKnownFact(
  id: string,
  raw: Record<string, unknown>,
  nowMs: number
): CanonicalKnownFact | null {
  const claim = toClaim(id, raw);
  if (claim) {
    if (claim.forgottenAt !== null || claim.retractedByUser) return null;
    if (
      claim.epistemicState === 'quarantined' ||
      claim.epistemicState === 'retracted' ||
      claim.epistemicState === 'superseded' ||
      claim.retiredAt !== null
    ) {
      return null;
    }
    if (claim.validTo !== null) {
      const endMs = Date.parse(claim.validTo);
      if (!Number.isFinite(endMs) || endMs <= nowMs) return null;
    } else if (!isCurrent(claim)) {
      return null;
    }
    if (claim.confidence < MIN_CANONICAL_CONFIDENCE) return null;
    return {
      id: claim.id,
      subject: canonicalKnownSubject(claim.subjectId),
      detail: canonicalKnownDetail(claim.attribute, claim.value),
      learnedAt: claim.learnedAt,
      ...(claim.source === 'manual' && { fromYou: true }),
    };
  }
  if (raw.v !== undefined || isInactiveUnversioned(raw, nowMs)) return null;
  if (typeof raw.confidence === 'number' && raw.confidence < MIN_CANONICAL_CONFIDENCE) return null;
  const val = typeof raw.value === 'string' ? raw.value.trim() : '';
  const subj = typeof raw.subjectId === 'string' ? raw.subjectId.trim() : '';
  if (!val || !subj) return null;
  const attr = typeof raw.attribute === 'string' ? raw.attribute.trim() : 'other';
  return {
    id,
    subject: canonicalKnownSubject(subj),
    detail: canonicalKnownDetail(attr, val),
    ...(typeof raw.learnedAt === 'string' && { learnedAt: raw.learnedAt }),
    ...(raw.source === 'manual' && { fromYou: true }),
  };
}

export async function listCanonicalKnownFactsFromRoot(
  userRoot: FirebaseFirestore.DocumentReference,
  forgotten: readonly string[],
  nowMs: number = Date.now()
): Promise<CanonicalKnownFact[]> {
  const col = userRoot.collection('facts');
  const newest = await col.orderBy('lastConfirmedAt', 'desc').limit(CANONICAL_SCAN_LIMIT).get();
  const snap = newest.docs.length > 0 ? newest : await col.limit(CANONICAL_SCAN_LIMIT).get();
  return snap.docs
    .map((d) => toCanonicalKnownFact(d.id, d.data(), nowMs))
    .filter(
      (f): f is CanonicalKnownFact =>
        f !== null && !isForgotten(`${f.subject} ${f.detail}`, forgotten)
    );
}

export function canonicalToLegacyData(
  id: string,
  raw: Record<string, unknown>
): Record<string, unknown> | null {
  const claim = toClaim(id, raw);
  if (claim) {
    const { key, value } = splitCanonicalAttributeValue(claim.attribute, claim.value);
    const active =
      claim.forgottenAt === null &&
      !claim.retractedByUser &&
      claim.epistemicState !== 'quarantined' &&
      claim.epistemicState !== 'retracted' &&
      claim.epistemicState !== 'superseded' &&
      claim.retiredAt === null &&
      (claim.validTo === null
        ? isCurrent(claim)
        : Number.isFinite(Date.parse(claim.validTo)) && Date.parse(claim.validTo) > Date.now());
    return {
      entityName: subjectIdToEntityName(claim.subjectId),
      key,
      value,
      confidence: claim.confidence,
      extractedAt: claim.learnedAt,
      ...(claim.source === 'manual' && { source: 'user-correction' }),
      ...(!active && {
        forgottenAt: claim.forgottenAt ?? claim.retiredAt ?? claim.validTo ?? claim.lastConfirmedAt,
      }),
      _canonicalDocId: id,
    };
  }
  if (raw.v !== undefined) return null;
  if (typeof raw.value !== 'string' || !raw.value.trim()) return null;
  const subjectRaw =
    typeof raw.subjectId === 'string' ? raw.subjectId : String(raw.entityName ?? '');
  if (!subjectRaw.trim()) return null;
  const attr = typeof raw.attribute === 'string' ? raw.attribute : String(raw.key ?? '');
  const { key, value } = splitCanonicalAttributeValue(attr || 'other', raw.value);
  const inactive = isInactiveUnversioned(raw, Date.now());
  return {
    entityName: subjectIdToEntityName(subjectRaw),
    key,
    value,
    confidence: typeof raw.confidence === 'number' ? raw.confidence : 0.8,
    ...(typeof raw.learnedAt === 'string' && { extractedAt: raw.learnedAt }),
    ...(inactive && {
      forgottenAt:
        typeof raw.forgottenAt === 'string'
          ? raw.forgottenAt
          : typeof raw.retiredAt === 'string'
            ? raw.retiredAt
            : new Date().toISOString(),
    }),
    _canonicalDocId: id,
  };
}
