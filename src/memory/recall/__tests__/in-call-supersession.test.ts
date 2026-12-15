import { describe, expect, it } from 'vitest';
import {
  asConceptId,
  asEdgeId,
  asEntityId,
  asHyperedgeId,
  createDefaultSalienceState,
  ONTOLOGY_SCHEMA_VERSION,
  type OntologyEdge,
  type OntologyEntity,
  type OntologyHyperedge,
} from '../../ontology/index.js';
import { hybridRrfRecall, type OntologyRecallSnapshot } from '../hybrid-rrf-recall.js';
import {
  applyInCallOverlay,
  createInCallOverlay,
  inCallSupersessionEnabled,
} from '../in-call-supersession.js';
import {
  factId,
  formatRecall,
  loadRecallSnapshot,
  recallForTurn,
  type RecallFact,
  type RecallSnapshot,
} from '../session-recall.js';

const T0 = Date.parse('2026-10-15T12:00:00.000Z');
const T1 = Date.parse('2026-10-15T12:02:00.000Z');
const T2 = Date.parse('2026-10-15T12:05:00.000Z');

const baseTemporal = {
  validFrom: '2026-01-01T00:00:00.000Z',
  validTo: null,
  eventDate: null,
  recordedAt: '2026-06-01T00:00:00.000Z',
  supersededAt: null,
  lastConfirmedAt: '2026-10-01T00:00:00.000Z',
  callerTimeZone: 'America/Chicago',
  temporalCertainty: 'exact' as const,
};

const baseProvenance = {
  speaker: 'caller' as const,
  personaId: null,
  sourceKind: 'voice_turn' as const,
  sessionId: 'sess_1',
  turnId: 'turn_1',
  utteredAt: '2026-06-01T00:00:00.000Z',
  charSpan: null,
  quoteHash: null,
  quotePreview: null,
  externalUri: null,
  kind: 'evidence' as const,
};

const baseBelief = {
  mean: 0.9,
  variance: 0.02,
  observationCount: 2,
  calibrationBucket: 'direct_confirmed' as const,
};

describe('in-call contradiction supersession overlay', () => {
  it('immediately suppresses superseded job fact on subsequent turns while preserving past queries', () => {
    const oldJob: RecallFact = {
      entity: 'Speaker',
      key: 'current_job',
      value: 'baker at Rise and Grind',
      confidence: 0.9,
      extractedAt: '2026-08-01T00:00:00.000Z',
    };
    const overlay = createInCallOverlay();
    const snap: RecallSnapshot = {
      facts: [oldJob],
      followUps: [],
      inCallOverlay: overlay,
    };

    // Turn 1: live mid-call job update
    const entries = overlay.observeUtterance(
      snap,
      'I left Rise and Grind and started a new job at Northwind today.',
      T0
    );
    expect(entries.length).toBeGreaterThan(0);
    expect(overlay.supersededFactIds().has(factId(oldJob))).toBe(true);

    // Base snapshot is never mutated
    expect(oldJob.invalidAt).toBeUndefined();
    expect(oldJob.supersededAt).toBeUndefined();

    // Turn 2: present query suppresses old job and surfaces new employer
    const present = recallForTurn(
      snap,
      'My new job at work has been busy',
      new Set(),
      4,
      2,
      new Map(),
      {
        semantic: new Map(),
        now: T1,
      }
    );
    expect(present.some((f) => f.value.includes('Rise and Grind'))).toBe(false);
    expect(present.some((f) => f.value.includes('Northwind'))).toBe(true);

    // Turn 3: historical query still retrieves the superseded prior job
    const past = recallForTurn(
      snap,
      'Where did I work before at my old job?',
      new Set(),
      4,
      2,
      new Map(),
      {
        semantic: new Map(),
        now: T2,
      }
    );
    const oldRecalled = past.find((f) => f.value.includes('Rise and Grind'));
    expect(oldRecalled).toBeDefined();
    expect(oldRecalled?.supersededAt).toBe(new Date(T0).toISOString());
    const note = formatRecall(past, [], 'Eli', T2);
    expect(note).toContain('[no longer true: how things were before]');
  });

  it('handles city move without cross-superseding current location vs home', () => {
    const homeFact: RecallFact = {
      entity: 'Speaker',
      key: 'home',
      value: 'Austin',
      confidence: 0.9,
    };
    const visitFact: RecallFact = {
      entity: 'Speaker',
      key: 'current location',
      value: 'visiting Chicago',
      confidence: 0.9,
    };
    const overlay = createInCallOverlay();
    const snap: RecallSnapshot = {
      facts: [homeFact, visitFact],
      followUps: [],
      inCallOverlay: overlay,
    };

    overlay.observeUtterance(snap, 'We just moved from Austin to Seattle!', T0);
    expect(overlay.supersededFactIds().has(factId(homeFact))).toBe(true);
    expect(overlay.supersededFactIds().has(factId(visitFact))).toBe(false);

    const projected = applyInCallOverlay(snap, overlay);
    expect(projected.facts.some((f) => f.key === 'home' && f.value === 'Seattle')).toBe(true);
  });

  it('reschedules only the matching appointment/hyperedge and leaves unrelated schedules intact', () => {
    const dentistFact: RecallFact = {
      entity: 'Speaker',
      key: 'dentist appointment',
      value: 'Thursday at 2pm',
      confidence: 0.9,
    };
    const vetFact: RecallFact = {
      entity: 'Biscuit',
      key: 'vet appointment',
      value: 'Monday morning',
      confidence: 0.9,
    };
    const selfEnt: OntologyEntity = {
      v: ONTOLOGY_SCHEMA_VERSION,
      id: asEntityId('self'),
      userId: 'u1',
      type: 'self',
      canonicalKey: 'self',
      canonicalName: 'Self',
      aliases: [],
      searchTokens: ['self'],
      conceptIds: [],
      openLabels: [],
      domains: ['general'],
      sensitivity: 'ordinary',
      externalUris: [],
      embedding: null,
      salience: createDefaultSalienceState(new Date(T0).toISOString()),
      mergedIntoId: null,
      mergedFromIds: [],
      sourceRefs: ['c1'],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: new Date(T0).toISOString(),
      forgottenAt: null,
    };
    const dentistHyperedge: OntologyHyperedge = {
      v: ONTOLOGY_SCHEMA_VERSION,
      id: asHyperedgeId('hyp_dentist'),
      userId: 'u1',
      eventConceptId: asConceptId('concept_appt'),
      trigger: 'dentist_appointment',
      summary: 'Dentist appointment scheduled Thursday at 2pm',
      roles: [{ role: 'agent', entityId: selfEnt.id }],
      temporal: baseTemporal,
      lifecycle: 'upcoming',
      affect: { primaryEmotion: null, valence: 0, intensity: 0.1 },
      parentHyperedgeId: null,
      causalPrevIds: [],
      causalNextIds: [],
      evidenceClaimIds: [],
      domain: 'dates',
      topicIds: [],
      sensitivity: 'ordinary',
      belief: baseBelief,
      provenance: baseProvenance,
      embedding: null,
      forgottenAt: null,
    };
    const overlay = createInCallOverlay();
    const snap: RecallSnapshot = {
      facts: [dentistFact, vetFact],
      followUps: [],
      ontologySnapshot: { entities: [selfEnt], edges: [], hyperedges: [dentistHyperedge] },
      inCallOverlay: overlay,
    };

    overlay.observeUtterance(snap, 'My dentist appointment got rescheduled to next Friday.', T0);
    expect(overlay.supersededFactIds().has(factId(dentistFact))).toBe(true);
    expect(overlay.supersededFactIds().has(factId(vetFact))).toBe(false);
    expect(overlay.supersededOntologyIds().has(dentistHyperedge.id)).toBe(true);

    // Hybrid RRF recall hides invalidated dentist hyperedge on present turn, keeps it on past turn
    const projected = applyInCallOverlay(snap, overlay);
    const present = hybridRrfRecall(projected, 'when is my dentist appointment?', { now: T1 });
    expect(present.hyperedges.map((h) => h.id)).not.toContain(dentistHyperedge.id);
    expect(present.facts.some((f) => f.value.toLowerCase().includes('next friday'))).toBe(true);

    const past = hybridRrfRecall(projected, 'when was my dentist appointment before?', { now: T2 });
    expect(past.hyperedges.map((h) => h.id)).toContain(dentistHyperedge.id);
  });

  it('updates only targeted preferences and ignores interrogative questions', () => {
    const coffeeFact: RecallFact = {
      entity: 'Speaker',
      key: 'drink_preference',
      value: 'drinks black coffee every morning',
      confidence: 0.9,
    };
    const musicFact: RecallFact = {
      entity: 'Speaker',
      key: 'favorite_music',
      value: 'jazz piano',
      confidence: 0.9,
    };
    const overlay = createInCallOverlay();
    const snap: RecallSnapshot = {
      facts: [coffeeFact, musicFact],
      followUps: [],
      inCallOverlay: overlay,
    };

    // Questions never trigger false supersession
    expect(overlay.observeUtterance(snap, 'Did I switch from coffee to tea?', T0)).toEqual([]);
    expect(overlay.supersededFactIds().size).toBe(0);

    // Declarative switch supersedes coffee, preserves music
    overlay.observeUtterance(snap, 'I switched from coffee to matcha.', T0);
    expect(overlay.supersededFactIds().has(factId(coffeeFact))).toBe(true);
    expect(overlay.supersededFactIds().has(factId(musicFact))).toBe(false);
  });

  it('supports explicit supersedeFact and ontology edge invalidation mid-call', () => {
    const selfEnt: OntologyEntity = {
      v: ONTOLOGY_SCHEMA_VERSION,
      id: asEntityId('self'),
      userId: 'u1',
      type: 'self',
      canonicalKey: 'self',
      canonicalName: 'Self',
      aliases: [],
      searchTokens: ['self'],
      conceptIds: [],
      openLabels: [],
      domains: ['work'],
      sensitivity: 'ordinary',
      externalUris: [],
      embedding: null,
      salience: createDefaultSalienceState(new Date(T0).toISOString()),
      mergedIntoId: null,
      mergedFromIds: [],
      sourceRefs: ['c1'],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: new Date(T0).toISOString(),
      forgottenAt: null,
    };
    const oldOrg: OntologyEntity = {
      ...selfEnt,
      id: asEntityId('ent_old_org'),
      type: 'organization',
      canonicalKey: 'organization:acme',
      canonicalName: 'Acme',
      searchTokens: ['acme'],
    };
    const workEdge: OntologyEdge = {
      v: ONTOLOGY_SCHEMA_VERSION,
      id: asEdgeId('edge_work_acme'),
      userId: 'u1',
      sourceId: selfEnt.id,
      targetId: oldOrg.id,
      predicate: 'works_at',
      qualifier: null,
      views: ['entity'],
      temporal: baseTemporal,
      strength: 0.9,
      belief: baseBelief,
      valence: 0.1,
      domain: 'work',
      sensitivity: 'ordinary',
      supportingClaimIds: [],
      provenance: baseProvenance,
      forgottenAt: null,
    };
    const ont: OntologyRecallSnapshot = {
      entities: [selfEnt, oldOrg],
      edges: [workEdge],
      hyperedges: [],
    };
    const oldFact: RecallFact = {
      entity: 'Speaker',
      key: 'employer',
      value: 'Acme',
      confidence: 0.9,
    };
    const overlay = createInCallOverlay();
    const snap: RecallSnapshot = {
      facts: [oldFact],
      followUps: [],
      ontologySnapshot: ont,
      inCallOverlay: overlay,
    };

    overlay.supersedeFact(
      snap,
      { entity: 'Speaker', key: 'employer', value: 'Helios', supersedesOntologyId: workEdge.id },
      T0
    );
    expect(overlay.supersededFactIds().has(factId(oldFact))).toBe(true);
    expect(overlay.supersededOntologyIds().has(workEdge.id)).toBe(true);

    const present = hybridRrfRecall(applyInCallOverlay(snap, overlay), 'Acme employer Helios', {
      now: T1,
    });
    expect(present.edges).toEqual([]);
    expect(present.facts.map((f) => f.value)).toEqual(['Helios']);
  });

  it('wires IN_CALL_SUPERSESSION flag cleanly in loadRecallSnapshot (off by default)', async () => {
    const store = { facts: async () => [], summaries: async () => [] };
    expect(inCallSupersessionEnabled({})).toBe(false);
    expect((await loadRecallSnapshot(store, 'u1', 3, {})).inCallOverlay).toBeUndefined();
    expect(
      (await loadRecallSnapshot(store, 'u1', 3, { IN_CALL_SUPERSESSION: 'on' })).inCallOverlay
    ).toBeDefined();
  });
});
