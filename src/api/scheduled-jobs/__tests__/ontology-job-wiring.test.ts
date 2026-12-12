/**
 * Unit tests for Wave 2C ontology scheduled-job mappers:
 * - StoredOntologyPrediction -> MomentPrediction mapping (excludes crisis_isolated & forgotten)
 * - StoredOntologyEntity openLabels -> k-anonymous ConceptObservation extraction (SHA-256 callerHash)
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

function makeEntity(overrides: Partial<StoredOntologyEntity> = {}): StoredOntologyEntity {
  return {
    id: 'ent_test_1',
    type: 'Goal',
    conceptIds: [],
    openLabels: ['dawn jog', 'morning stride'],
    domains: ['health'],
    embedding: [0.2, 0.4, 0.8],
    sourceRefs: [{ sessionId: 'sess-99' }],
    sensitivity: 'ordinary',
    updatedAt: '2026-12-12T11:00:00Z',
    forgottenAt: null,
    mergedIntoId: null,
    ...overrides,
  };
}

const FIXED_NOW_MS = Date.parse('2026-12-12T12:00:00Z');

describe('ontology-job-mappers', () => {
  it('maps active non-crisis predictions and drops crisis_isolated / forgotten / resolved ones', () => {
    const mapped = mapOntologyPredictionsToMoments(
      'user-sam',
      [
        makePrediction(),
        makePrediction({ id: 'prd_crisis', sensitivity: 'crisis_isolated' }),
        makePrediction({ id: 'prd_forgotten', forgottenAt: '2026-12-12T11:00:00Z' }),
        makePrediction({ id: 'prd_resolved', status: 'confirmed' }),
        makePrediction({
          id: 'prd_opp',
          kind: 'Opportunity',
          sensitivity: 'delicate',
          intervention: { channel: 'in_call_opener', requiresFocusClear: false },
        }),
      ],
      FIXED_NOW_MS
    );

    expect(mapped).toHaveLength(2);
    expect(mapped[0]).toMatchObject({
      id: 'prd_test_1',
      kind: 'risk',
      suggestedChannel: 'sms_draft',
      probability: 0.84,
      focusHold: true,
      sensitivity: 'normal',
    });
    expect(mapped[1]).toMatchObject({
      id: 'prd_opp',
      kind: 'opportunity',
      suggestedChannel: 'voice',
      focusHold: false,
      sensitivity: 'delicate',
    });
  });

  it('extracts k-anonymous ConceptObservations with hashed callerHash and excludes sensitive/merged/forgotten entities', () => {
    const obs = extractConceptObservations(
      'raw-uid-sam-123',
      [
        makeEntity(),
        makeEntity({ id: 'ent_crisis', sensitivity: 'crisis_isolated', openLabels: ['private'] }),
        makeEntity({
          id: 'ent_forgotten',
          forgottenAt: '2026-12-12T10:00:00Z',
          openLabels: ['old'],
        }),
        makeEntity({ id: 'ent_merged', mergedIntoId: 'ent_test_1', openLabels: ['dup'] }),
        makeEntity({ id: 'ent_no_vec', embedding: null, openLabels: ['no-embed'] }),
      ],
      FIXED_NOW_MS
    );

    expect(obs).toHaveLength(2);
    expect(obs.map((o) => o.label)).toEqual(['dawn jog', 'morning stride']);
    expect(obs[0]?.callerHash).toMatch(/^[0-9a-f]{24}$/);
    expect(obs[0]?.callerHash).not.toContain('raw-uid-sam-123');
    expect(obs[0]?.sessionId).toBe('sess-99');
    expect(obs[0]?.domain).toBe('health');
  });
});
