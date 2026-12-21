/**
 * Pure mappers and Firestore readers for scheduled ontology jobs:
 * - `bogle_users/{uid}/ontology_predictions` -> `MomentPrediction[]` (fail-closed on
 *   `crisis_locked`, `minor_held`, forgotten, and unrecognized sensitivity tiers)
 * - `bogle_users/{uid}/ontology_entities` openLabels -> k-anonymous `ConceptObservation[]`
 *   (SHA-256 `callerHash`, `ordinary`-sensitivity only, canonical domain/entity allowlists)
 *
 * @module api/scheduled-jobs/ontology-job-mappers
 */

import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { flagOn } from '../../config/env-flag.js';
import type { MomentPrediction } from '../../intelligence/dreaming/index.js';
import type { runWeeklyConceptEvolution } from '../../memory/ontology/use-cases/index.js';
import type { DraftChannel } from '../../services/actions/index.js';
import { isErasedOrErasing } from '../../utils/erasing-mark.js';

type ConceptObservation = Parameters<typeof runWeeklyConceptEvolution>[1]['observations'][number];
type CanonicalDomain = ConceptObservation['domain'];
type CanonicalEntityType = ConceptObservation['coreEntityType'];

const CANONICAL_DOMAINS: ReadonlySet<string> = new Set([
  'general',
  'people',
  'dates',
  'health',
  'money',
  'practice',
  'work',
]);

const CANONICAL_ENTITY_TYPES: ReadonlySet<string> = new Set([
  'self',
  'person',
  'organization',
  'place',
  'event',
  'goal',
  'commitment',
  'value',
  'habit_pattern',
  'artifact',
]);

export interface StoredOntologyPrediction {
  readonly id?: string;
  readonly userId?: string;
  readonly kind?: string;
  readonly summary?: string;
  readonly confidence?: number;
  readonly status?: string;
  readonly domain?: string;
  readonly sensitivity?: string;
  readonly forgottenAt?: string | null;
  readonly targetWindow?: { readonly endAt?: string };
  readonly intervention?: {
    readonly channel?: string;
    readonly requiresFocusClear?: boolean;
  };
}

interface StoredOpenLabel {
  readonly label?: string;
}

export interface StoredOntologyEntity {
  readonly id?: string;
  readonly type?: string;
  readonly openLabels?: readonly (StoredOpenLabel | string)[];
  readonly domains?: readonly string[];
  readonly embedding?: readonly number[] | null;
  readonly conceptIds?: readonly string[];
  readonly sourceRefs?: readonly string[];
  readonly sensitivity?: string;
  readonly updatedAt?: string;
  readonly forgottenAt?: string | null;
  readonly mergedIntoId?: string | null;
}

function readOpenLabelText(entry: StoredOpenLabel | string | null | undefined): string {
  if (typeof entry === 'string') return entry.trim();
  if (entry && typeof entry === 'object' && typeof entry.label === 'string') {
    return entry.label.trim();
  }
  return '';
}

function readFirstSourceRef(refs: readonly string[] | undefined): string {
  if (!Array.isArray(refs)) return 'consolidation';
  const first = refs.find((r) => typeof r === 'string' && r.trim().length > 0);
  return first ? first.trim() : 'consolidation';
}

function toCanonicalDomain(raw: string | undefined): CanonicalDomain {
  const normalized = raw?.trim().toLowerCase();
  return normalized && CANONICAL_DOMAINS.has(normalized)
    ? (normalized as CanonicalDomain)
    : 'general';
}

function toCanonicalEntityType(raw: string | undefined): CanonicalEntityType {
  const normalized = raw?.trim().toLowerCase();
  return normalized && CANONICAL_ENTITY_TYPES.has(normalized)
    ? (normalized as CanonicalEntityType)
    : 'goal';
}

function mapPredictionKind(kind: string | undefined): MomentPrediction['kind'] {
  if (kind === 'Risk') return 'risk';
  if (kind === 'Opportunity') return 'opportunity';
  return 'anticipation';
}

function mapSuggestedChannel(channel: string | undefined): DraftChannel {
  if (channel === 'proactive_text') return 'sms_draft';
  if (channel === 'in_call_opener' || channel === 'in_call_when_relevant') return 'voice';
  return 'in_app_card';
}

/**
 * Fail-closed mapping from canonical ontology `SensitivityTier` to Moment Radar sensitivity.
 * Drops `crisis_locked`, `minor_held`, missing, and any unrecognized sensitivity tiers.
 */
function mapSensitivity(tier: string | undefined): MomentPrediction['sensitivity'] | null {
  if (tier === 'ordinary') return 'normal';
  if (tier === 'let_them_lead') return 'let_them_lead';
  if (tier === 'private_sensitive') return 'delicate';
  return null;
}

/** Map active stored ontology predictions into MomentPredictions (fail-closed on sensitivity). */
export function mapOntologyPredictionsToMoments(
  userId: string,
  predictions: readonly StoredOntologyPrediction[],
  nowMs: number
): MomentPrediction[] {
  const out: MomentPrediction[] = [];
  for (const pred of predictions) {
    if (pred.forgottenAt !== null && pred.forgottenAt !== undefined) continue;
    if (pred.status !== 'active') continue;
    const sensitivity = mapSensitivity(pred.sensitivity);
    if (sensitivity === null) continue;
    if (!pred.id || !pred.summary || typeof pred.confidence !== 'number') continue;
    out.push({
      id: pred.id,
      userId: pred.userId ?? userId,
      kind: mapPredictionKind(pred.kind),
      domain: toCanonicalDomain(pred.domain),
      probability: pred.confidence,
      suggestedChannel: mapSuggestedChannel(pred.intervention?.channel),
      draftSummary: pred.summary,
      expiresAtIso: pred.targetWindow?.endAt ?? new Date(nowMs + 86_400_000).toISOString(),
      focusHold: pred.intervention?.requiresFocusClear === true,
      sensitivity,
    });
  }
  return out;
}

/**
 * Extract k-anonymous ConceptObservations from `ordinary`-sensitivity stored entities
 * with openLabels + embeddings. Excludes `crisis_locked`, `minor_held`, `private_sensitive`,
 * `let_them_lead`, forgotten, merged, and unrecognized sensitivity tiers fail-closed.
 */
export function extractConceptObservations(
  userId: string,
  entities: readonly StoredOntologyEntity[],
  nowMs: number
): ConceptObservation[] {
  const callerHash = createHash('sha256')
    .update(`concept-obs:${userId}`)
    .digest('hex')
    .slice(0, 24);
  const out: ConceptObservation[] = [];
  for (const entity of entities) {
    if (
      (entity.forgottenAt !== null && entity.forgottenAt !== undefined) ||
      (entity.mergedIntoId !== null && entity.mergedIntoId !== undefined) ||
      entity.sensitivity !== 'ordinary' ||
      !Array.isArray(entity.embedding) ||
      entity.embedding.length === 0 ||
      !Array.isArray(entity.openLabels) ||
      entity.openLabels.length === 0
    ) {
      continue;
    }
    const domain = toCanonicalDomain(entity.domains?.[0]);
    const coreEntityType = toCanonicalEntityType(entity.type);
    const sessionId = readFirstSourceRef(entity.sourceRefs);
    const observedAt = entity.updatedAt ?? new Date(nowMs).toISOString();
    const parentConceptIds = entity.conceptIds as ConceptObservation['parentConceptIds'];
    for (const rawLabel of entity.openLabels) {
      const trimmed = readOpenLabelText(rawLabel);
      if (!trimmed) continue;
      out.push({
        label: trimmed,
        callerHash,
        sessionId,
        domain,
        coreEntityType,
        embedding: entity.embedding,
        observedAt,
        ...(parentConceptIds && parentConceptIds.length > 0 && { parentConceptIds }),
      });
    }
  }
  return out;
}

/** Load active ontology predictions from Firestore for a caller when ONTOLOGY_CORE is enabled. */
export async function loadActiveOntologyMoments(
  db: Firestore,
  userId: string
): Promise<MomentPrediction[]> {
  if (!flagOn('ONTOLOGY_CORE')) return [];
  const userDoc = await db.collection('bogle_users').doc(userId).get();
  if (isErasedOrErasing(userDoc)) return [];
  const snap = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('ontology_predictions')
    .where('status', '==', 'active')
    .limit(50)
    .get();
  const docs = snap.docs.map((d) => ({
    ...(d.data() as StoredOntologyPrediction),
    id: d.id,
  }));
  return mapOntologyPredictionsToMoments(userId, docs, Date.now());
}

/** Load k-anonymous concept observations from Firestore entities when ONTOLOGY_CORE is enabled. */
export async function loadUserConceptObservations(
  db: Firestore,
  userId: string
): Promise<ConceptObservation[]> {
  if (!flagOn('ONTOLOGY_CORE')) return [];
  const userDoc = await db.collection('bogle_users').doc(userId).get();
  if (isErasedOrErasing(userDoc)) return [];
  const snap = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('ontology_entities')
    .limit(100)
    .get();
  const docs = snap.docs.map((d) => ({
    ...(d.data() as StoredOntologyEntity),
    id: d.id,
  }));
  return extractConceptObservations(userId, docs, Date.now());
}
