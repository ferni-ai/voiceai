/**
 * Unit tests for Wave 2C ontology scheduled-job mappers:
 * - StoredOntologyPrediction -> MomentPrediction mapping (fail-closed on crisis_locked,
 *   minor_held, unrecognized sensitivity tiers, forgotten, and non-active statuses)
 * - StoredOntologyEntity openLabels -> k-anonymous ConceptObservation extraction (SHA-256
 *   callerHash, ordinary-sensitivity only, canonical domain & entity type validation)
 */
import { describe, expect, it } from 'vitest';
import {
  extractConceptObservations,
  mapOntologyPredictionsToMoments,
  type StoredOntologyEntity,
  type StoredOntologyPrediction,
} from '../ontology-job-mappers.js';

function makePrediction(
  overrides: Partial<StoredOntologyPrediction> = {}
): StoredOntologyPrediction {
  return {
    id: 'prd_test_1',
    userId: 'user-sam',
    kind: 'Risk',
    summary: 'Heavy meeting block ahead',
    confidence: 0.84,
    targetWindow: { endAt: '2026-12-13T17:00:00Z' },
    intervention: { channel: 'proactive_text', requiresFocusClear: true },
    status: 'active',
    domain: 'work',
    sensitivity: 'ordinary',
    forgottenAt: null,
    ...overrides,
  };
}

function makeOpenLabel(label: string) {
  return {
    label,
    conceptId: null,
    confidence: 0.88,
    evidenceClaimIds: ['clm_00000001'],
    addedAt: '2026-12-12T11:00:00Z',
  };
}

function makeEntity(overrides: Partial<StoredOntologyEntity> = {}): StoredOntologyEntity {
  return {
    id: 'ent_test_1',
    type: 'goal',
    conceptIds: [],
    openLabels: [makeOpenLabel('dawn-jog'), makeOpenLabel('morning-stride')],
    domains: ['health'],
    embedding: [0.2, 0.4, 0.8],
    sourceRefs: ['sess-99'],
    sensitivity: 'ordinary',
    updatedAt: '2026-12-12T11:00:00Z',
    forgottenAt: null,
    mergedIntoId: null,
    ...overrides,
  };
}

const FIXED_NOW_MS = Date.parse('2026-12-12T12:00:00Z');

describe('ontology-job-mappers', () => {
  it('maps active predictions and drops crisis_locked, minor_held, unknown, forgotten, and resolved ones', () => {
    const mapped = mapOntologyPredictionsToMoments(
      'user-sam',
      [
        makePrediction(),
        makePrediction({ id: 'prd_crisis', sensitivity: 'crisis_locked' }),
        makePrediction({ id: 'prd_minor', sensitivity: 'minor_held' }),
        makePrediction({ id: 'prd_unknown', sensitivity: 'unrecognized_tier' }),
        makePrediction({ id: 'prd_forgotten', forgottenAt: '2026-12-12T11:00:00Z' }),
        makePrediction({ id: 'prd_resolved', status: 'confirmed' }),
        makePrediction({
          id: 'prd_private',
          kind: 'Opportunity',
          sensitivity: 'private_sensitive',
          domain: 'unknown_domain',
          intervention: { channel: 'in_call_opener', requiresFocusClear: false },
        }),
        makePrediction({
          id: 'prd_lead',
          kind: 'Anticipation',
          sensitivity: 'let_them_lead',
        }),
      ],
      FIXED_NOW_MS
    );

    expect(mapped).toHaveLength(3);
    expect(mapped[0]).toMatchObject({
      id: 'prd_test_1',
      kind: 'risk',
      domain: 'work',
      suggestedChannel: 'sms_draft',
      probability: 0.84,
      focusHold: true,
      sensitivity: 'normal',
    });
    expect(mapped[1]).toMatchObject({
      id: 'prd_private',
      kind: 'opportunity',
      domain: 'general',
      suggestedChannel: 'voice',
      focusHold: false,
      sensitivity: 'delicate',
    });
    expect(mapped[2]).toMatchObject({
      id: 'prd_lead',
      kind: 'anticipation',
      sensitivity: 'let_them_lead',
    });
  });

  it('extracts k-anonymous ConceptObservations from ordinary entities only and normalizes domain/type to canonical allowlists', () => {
    const obs = extractConceptObservations(
      'raw-uid-sam-123',
      [
        makeEntity(),
        makeEntity({
          id: 'ent_crisis',
          sensitivity: 'crisis_locked',
          openLabels: [makeOpenLabel('private')],
        }),
        makeEntity({
          id: 'ent_minor',
          sensitivity: 'minor_held',
          openLabels: [makeOpenLabel('minor-topic')],
        }),
        makeEntity({
          id: 'ent_private',
          sensitivity: 'private_sensitive',
          openLabels: [makeOpenLabel('sensitive-topic')],
        }),
        makeEntity({
          id: 'ent_forgotten',
          forgottenAt: '2026-12-12T10:00:00Z',
          openLabels: [makeOpenLabel('old')],
        }),
        makeEntity({
          id: 'ent_merged',
          mergedIntoId: 'ent_test_1',
          openLabels: [makeOpenLabel('dup')],
        }),
        makeEntity({
          id: 'ent_no_vec',
          embedding: null,
          openLabels: [makeOpenLabel('no-embed')],
        }),
        makeEntity({
          id: 'ent_bad_enums',
          type: 'InvalidType',
          domains: ['other'],
          openLabels: [makeOpenLabel('stretch-break')],
        }),
      ],
      FIXED_NOW_MS
    );

    expect(obs).toHaveLength(3);
    expect(obs.map((o) => o.label)).toEqual(['dawn-jog', 'morning-stride', 'stretch-break']);
    expect(obs[0]?.callerHash).toMatch(/^[0-9a-f]{24}$/);
    expect(obs[0]?.callerHash).not.toContain('raw-uid-sam-123');
    expect(obs[0]?.sessionId).toBe('sess-99');
    expect(obs[0]?.domain).toBe('health');
    expect(obs[0]?.coreEntityType).toBe('goal');
    expect(obs[2]?.domain).toBe('general');
    expect(obs[2]?.coreEntityType).toBe('goal');
  });
});
