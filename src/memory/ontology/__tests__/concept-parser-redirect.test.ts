/**
 * Unit tests for strict runtime parsing (`toOntologyConcept`) and O(1) redirect
 * resolution (`buildConceptRedirectTable`, `resolveConceptRedirect`).
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it } from 'vitest';
import { toOntologyConcept, type OntologyConcept } from '../domain/concept.js';
import {
  buildConceptRedirectTable,
  indexConceptsById,
  resolveConceptRedirect,
} from '../domain/concept-lattice.js';
import { ONTOLOGY_SCHEMA_VERSION, asConceptId, type ConceptId } from '../domain/primitives.js';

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

describe('toOntologyConcept strict runtime parser & redirect resolution', () => {
  it('rejects unknown keys, scope/ownerUserId mismatches, bad slots, and self-redirects', () => {
    const valid = makeConcept('cnc_valid');
    const { id, ...base } = valid;
    expect(toOntologyConcept(id, base)).toEqual(valid);

    expect(toOntologyConcept(id, { ...base, extraField: 'nope' })).toBeNull();
    expect(toOntologyConcept(id, { ...base, scope: 'user_custom', ownerUserId: null })).toBeNull();
    expect(
      toOntologyConcept(id, { ...base, scope: 'global_mkb', ownerUserId: 'u-sam' })
    ).toBeNull();
    expect(
      toOntologyConcept(id, {
        ...base,
        relations: [{ kind: 'is_a', targetConceptId: 'cnc_other', weight: 1.5 }],
      })
    ).toBeNull();
    expect(
      toOntologyConcept(id, {
        ...base,
        slots: [
          {
            name: 'bad_slot',
            cardinality: 'single',
            valueKind: 'number',
            rangeConceptId: null,
            defaultDomain: 'general',
            replaceable: true,
            decayHalfLifeDays: 0,
          },
        ],
      })
    ).toBeNull();
    expect(toOntologyConcept(id, { ...base, mergedIntoConceptId: id })).toBeNull();
    expect(toOntologyConcept(id, { ...base, splitIntoConceptIds: [id] })).toBeNull();
  });

  it('resolves active, merged, split, and cycle-detected redirects deterministically', () => {
    const winner = makeConcept('cnc_winner');
    const loser = makeConcept('cnc_loser', {
      lifecycle: 'merged',
      mergedIntoConceptId: winner.id,
    });
    const childA = makeConcept('cnc_child_a');
    const childB = makeConcept('cnc_child_b');
    const parent = makeConcept('cnc_parent', {
      lifecycle: 'split',
      splitIntoConceptIds: [childA.id, childB.id],
    });
    const cyc1 = makeConcept('cnc_cyc_1', { mergedIntoConceptId: asConceptId('cnc_cyc_2') });
    const cyc2 = makeConcept('cnc_cyc_2', { mergedIntoConceptId: asConceptId('cnc_cyc_1') });

    const all = [winner, loser, childA, childB, parent, cyc1, cyc2];
    const table = buildConceptRedirectTable(all);
    const byId = indexConceptsById(all);

    expect(table.get(winner.id)).toEqual({
      status: 'active',
      conceptId: winner.id,
      targetIds: [winner.id],
      hops: 0,
    });
    expect(table.get(loser.id)).toEqual({
      status: 'merged',
      originalConceptId: loser.id,
      canonicalConceptId: winner.id,
      targetIds: [winner.id],
      hops: 1,
    });
    expect(table.get(parent.id)).toEqual({
      status: 'split',
      originalConceptId: parent.id,
      splitConceptIds: [childA.id, childB.id],
      targetIds: [childA.id, childB.id],
      hops: 0,
    });
    expect(resolveConceptRedirect(byId, cyc1.id)).toEqual({ status: 'cycle_detected' });
    expect(resolveConceptRedirect(byId, asConceptId('cnc_missing') as ConceptId)).toEqual({
      status: 'not_found',
    });
  });

  it('handles split->merged->split cycles, split->split cycles, hop limits, and diamond splits safely', () => {
    // 1. split -> merged -> split cycle must return cycle_detected (never stack overflow)
    const splitParent = makeConcept('cnc_sp_parent', {
      lifecycle: 'split',
      splitIntoConceptIds: [asConceptId('cnc_sp_child')],
    });
    const mergedChild = makeConcept('cnc_sp_child', {
      lifecycle: 'merged',
      mergedIntoConceptId: splitParent.id,
    });
    const smTable = buildConceptRedirectTable([splitParent, mergedChild]);
    expect(smTable.get(splitParent.id)).toEqual({ status: 'cycle_detected' });
    expect(smTable.get(mergedChild.id)).toEqual({ status: 'cycle_detected' });

    // 2. split -> split cycle must return cycle_detected (never stack overflow)
    const ssA = makeConcept('cnc_ss_a', {
      lifecycle: 'split',
      splitIntoConceptIds: [asConceptId('cnc_ss_b')],
    });
    const ssB = makeConcept('cnc_ss_b', {
      lifecycle: 'split',
      splitIntoConceptIds: [asConceptId('cnc_ss_a')],
    });
    const ssTable = buildConceptRedirectTable([ssA, ssB]);
    expect(ssTable.get(ssA.id)).toEqual({ status: 'cycle_detected' });
    expect(ssTable.get(ssB.id)).toEqual({ status: 'cycle_detected' });

    // 3. Deep split chain exceeding maxHops must return max_hops_exceeded (never clamp >= 1)
    const d1 = makeConcept('cnc_d1', {
      lifecycle: 'split',
      splitIntoConceptIds: [asConceptId('cnc_d2')],
    });
    const d2 = makeConcept('cnc_d2', {
      lifecycle: 'split',
      splitIntoConceptIds: [asConceptId('cnc_d3')],
    });
    const d3 = makeConcept('cnc_d3', { lifecycle: 'active' });
    const dById = indexConceptsById([d1, d2, d3]);
    expect(resolveConceptRedirect(dById, d1.id, 1)).toEqual({ status: 'max_hops_exceeded' });
    expect(resolveConceptRedirect(dById, d1.id, 2)).toEqual({
      status: 'split',
      originalConceptId: d1.id,
      splitConceptIds: [d3.id],
      targetIds: [d3.id],
      hops: 0,
    });

    // 4. Diamond split (two split children merged into the same canonical leaf) is acyclic & valid
    const leaf = makeConcept('cnc_diamond_leaf');
    const left = makeConcept('cnc_diamond_l', {
      lifecycle: 'merged',
      mergedIntoConceptId: leaf.id,
    });
    const right = makeConcept('cnc_diamond_r', {
      lifecycle: 'merged',
      mergedIntoConceptId: leaf.id,
    });
    const root = makeConcept('cnc_diamond_root', {
      lifecycle: 'split',
      splitIntoConceptIds: [left.id, right.id],
    });
    expect(buildConceptRedirectTable([root, left, right, leaf]).get(root.id)).toEqual({
      status: 'split',
      originalConceptId: root.id,
      splitConceptIds: [leaf.id],
      targetIds: [leaf.id],
      hops: 0,
    });
  });
});
