/**
 * Unit tests for `CORE_SEED_CONCEPTS`, polyhierarchical lattice traversal, and
 * fail-closed `validateConceptDag` cycle rejection.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it } from 'vitest';
import {
  CONCEPT_RELATION_KINDS,
  toOntologyConcept,
  validateConceptDag,
  type OntologyConcept,
} from '../domain/concept.js';
import { getConceptAncestors, getConceptDescendants } from '../domain/concept-lattice.js';
import { CORE_SEED_CONCEPTS, CORE_SEED_CONCEPTS_BY_ID } from '../domain/core-seed-concepts.js';
import { ONTOLOGY_SCHEMA_VERSION, asConceptId } from '../domain/primitives.js';

const NOW = '2026-12-09T10:00:00.000Z';

function makeConcept(id: string, overrides: Partial<OntologyConcept> = {}): OntologyConcept {
  const cid = asConceptId(id);
  return {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: cid,
    scope: 'global_mkb',
    ownerUserId: null,
    schemaEpoch: 1,
    slug: id.replace(/[^a-z0-9]+/gi, '-').toLowerCase(),
    displayName: 'Generic Concept',
    description: 'Generic test concept description.',
    coreEntityType: 'habit_pattern',
    relations: [],
    slots: [],
    defaultDomain: 'general',
    defaultSensitivity: 'ordinary',
    prototypeEmbedding: null,
    lifecycle: 'active',
    mergedIntoConceptId: null,
    splitIntoConceptIds: [],
    stats: { instanceCount: 12, distinctCallers: 10, semanticCoherence: 0.9, lastObservedAt: NOW },
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('CORE_SEED_CONCEPTS curated ontology', () => {
  it('ships ~40 curated core_seed life concepts covering all 9 life areas with strict schema validity', () => {
    expect(CORE_SEED_CONCEPTS.length).toBeGreaterThanOrEqual(40);
    expect(CORE_SEED_CONCEPTS.length).toBeLessThanOrEqual(45);
    expect(CORE_SEED_CONCEPTS_BY_ID.size).toBe(CORE_SEED_CONCEPTS.length);

    const slugs = new Set<string>();
    const relationKindsPresent = new Set<string>();

    for (const concept of CORE_SEED_CONCEPTS) {
      expect(concept.scope).toBe('core_seed');
      expect(concept.ownerUserId).toBeNull();
      expect(concept.lifecycle).toBe('core_seed');
      expect(slugs.has(concept.slug)).toBe(false);
      slugs.add(concept.slug);

      for (const rel of concept.relations) {
        expect(
          CORE_SEED_CONCEPTS_BY_ID.has(rel.targetConceptId),
          `${concept.slug} -> ${rel.targetConceptId}`
        ).toBe(true);
        relationKindsPresent.add(rel.kind);
      }

      const { id, ...payload } = concept;
      expect(toOntologyConcept(id, payload), concept.slug).toEqual(concept);
    }

    for (const kind of CONCEPT_RELATION_KINDS) {
      expect(relationKindsPresent.has(kind), `missing relation kind ${kind}`).toBe(true);
    }

    const representativeSlugs = [
      'family-bond',
      'career-path',
      'health-wellness',
      'financial-health',
      'daily-routine',
      'life-goal',
      'hobby-creative',
      'life-stressor',
      'caregiving-role',
    ];
    for (const slug of representativeSlugs) {
      expect(slugs.has(slug), `missing life area representative ${slug}`).toBe(true);
    }
  });

  it('passes validateConceptDag as a 100% acyclic polyhierarchical DAG', () => {
    expect(validateConceptDag(CORE_SEED_CONCEPTS)).toEqual({ valid: true });
  });
});

describe('polyhierarchical lattice traversal', () => {
  it('traverses multiple parents (polyhierarchy) for ancestors and descendants', () => {
    const workStressAncestors = getConceptAncestors(
      CORE_SEED_CONCEPTS_BY_ID,
      asConceptId('cnc_core:work-stress')
    );
    expect(workStressAncestors).toEqual(
      expect.arrayContaining([
        asConceptId('cnc_core:life-stressor'),
        asConceptId('cnc_core:career-path'),
      ])
    );

    const fitnessAncestors = getConceptAncestors(
      CORE_SEED_CONCEPTS_BY_ID,
      asConceptId('cnc_core:physical-fitness')
    );
    expect(fitnessAncestors).toEqual(
      expect.arrayContaining([
        asConceptId('cnc_core:health-wellness'),
        asConceptId('cnc_core:daily-routine'),
      ])
    );

    const caregivingAncestors = getConceptAncestors(
      CORE_SEED_CONCEPTS_BY_ID,
      asConceptId('cnc_core:caregiving-role')
    );
    expect(caregivingAncestors).toEqual(
      expect.arrayContaining([
        asConceptId('cnc_core:family-bond'),
        asConceptId('cnc_core:relationship'),
        asConceptId('cnc_core:home-sanctuary'),
      ])
    );

    const healthDescendants = getConceptDescendants(
      CORE_SEED_CONCEPTS_BY_ID,
      asConceptId('cnc_core:health-wellness')
    );
    expect(healthDescendants).toEqual(
      expect.arrayContaining([
        asConceptId('cnc_core:sleep-quality'),
        asConceptId('cnc_core:physical-fitness'),
        asConceptId('cnc_core:mental-wellbeing'),
        asConceptId('cnc_core:medical-care'),
        asConceptId('cnc_core:mindfulness-practice'),
      ])
    );
  });
});

describe('validateConceptDag fail-closed cycle rejection', () => {
  it('rejects self-loop is_a and part_of relations', () => {
    const selfIsA = makeConcept('cnc_self_isa', {
      relations: [{ kind: 'is_a', targetConceptId: asConceptId('cnc_self_isa'), weight: 0.9 }],
    });
    expect(validateConceptDag([selfIsA])).toEqual({
      valid: false,
      reason: 'cycle',
      cyclePath: [asConceptId('cnc_self_isa'), asConceptId('cnc_self_isa')],
    });

    const selfPartOf = makeConcept('cnc_self_part', {
      relations: [{ kind: 'part_of', targetConceptId: asConceptId('cnc_self_part'), weight: 0.9 }],
    });
    expect(validateConceptDag([selfPartOf]).valid).toBe(false);
  });

  it('rejects 3-node mixed is_a/part_of cycles and cycles injected into core seeds', () => {
    const a = makeConcept('cnc_a', {
      relations: [{ kind: 'is_a', targetConceptId: asConceptId('cnc_b'), weight: 0.9 }],
    });
    const b = makeConcept('cnc_b', {
      relations: [{ kind: 'part_of', targetConceptId: asConceptId('cnc_c'), weight: 0.9 }],
    });
    const c = makeConcept('cnc_c', {
      relations: [{ kind: 'is_a', targetConceptId: asConceptId('cnc_a'), weight: 0.9 }],
    });
    const res = validateConceptDag([a, b, c]);
    expect(res.valid).toBe(false);
    if (!res.valid) {
      expect(res.reason).toBe('cycle');
      expect(res.cyclePath?.length).toBeGreaterThanOrEqual(4);
    }

    const poisonedCore = CORE_SEED_CONCEPTS.map((concept) =>
      concept.id === asConceptId('cnc_core:relationship')
        ? {
            ...concept,
            relations: [
              ...concept.relations,
              {
                kind: 'is_a' as const,
                targetConceptId: asConceptId('cnc_core:family-bond'),
                weight: 0.9,
              },
            ],
          }
        : concept
    );
    expect(validateConceptDag(poisonedCore).valid).toBe(false);
  });

  it('rejects duplicate concept IDs and self-redirects, while permitting symmetric analogous_to', () => {
    const x = makeConcept('cnc_x', {
      relations: [{ kind: 'analogous_to', targetConceptId: asConceptId('cnc_y'), weight: 0.8 }],
    });
    const y = makeConcept('cnc_y', {
      relations: [{ kind: 'analogous_to', targetConceptId: asConceptId('cnc_x'), weight: 0.8 }],
    });
    expect(validateConceptDag([x, y])).toEqual({ valid: true });

    expect(validateConceptDag([x, x])).toEqual({
      valid: false,
      reason: 'duplicate_id',
      conceptId: asConceptId('cnc_x'),
    });

    const selfMerged = makeConcept('cnc_self_redir', {
      mergedIntoConceptId: asConceptId('cnc_self_redir'),
    });
    expect(validateConceptDag([selfMerged])).toEqual({
      valid: false,
      reason: 'self_redirect',
      conceptId: asConceptId('cnc_self_redir'),
    });
  });
});
