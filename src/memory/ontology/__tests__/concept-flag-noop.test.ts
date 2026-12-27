/**
 * Flag-off zero-read/zero-write no-op tests for `ONTOLOGY_CONCEPT_EVOLUTION`.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { describe, expect, it, vi } from 'vitest';
import { CORE_SEED_CONCEPTS } from '../domain/core-seed-concepts.js';
import { asConceptId } from '../domain/primitives.js';
import type { OntologyConceptStore } from '../ports/concept-store.js';
import {
  ontologyConceptEvolutionEnabled,
  runWeeklyConceptEvolution,
} from '../use-cases/concept-evolution.js';
import { mergeConcepts, splitConcept } from '../use-cases/concept-merge-split.js';
import { promoteGlobalConcept, promoteUserConcept } from '../use-cases/concept-promotion.js';

const ON = { ONTOLOGY_CONCEPT_EVOLUTION: 'on' };
const OFF = { ONTOLOGY_CONCEPT_EVOLUTION: 'off' };
const UID = 'u-sam-rivera';
const T1 = new Date('2026-12-09T10:00:00.000Z');

describe('ONTOLOGY_CONCEPT_EVOLUTION flag-off no-op', () => {
  it('defaults to off and performs zero store reads/writes across every use-case when off', async () => {
    expect(ontologyConceptEvolutionEnabled({})).toBe(false);
    expect(ontologyConceptEvolutionEnabled(OFF)).toBe(false);
    expect(ontologyConceptEvolutionEnabled(ON)).toBe(true);

    const spyStore: OntologyConceptStore = {
      getGlobalConcept: vi.fn(),
      listGlobalConcepts: vi.fn(),
      saveGlobalConcept: vi.fn(),
      getUserConcept: vi.fn(),
      listUserConcepts: vi.fn(),
      saveUserConcept: vi.fn(),
      runBatch: vi.fn(),
    };

    expect(
      await promoteGlobalConcept(
        spyStore,
        CORE_SEED_CONCEPTS,
        {
          label: 'morning-mobility',
          domain: 'health',
          coreEntityType: 'habit_pattern',
          relations: [],
          prototypeEmbedding: [1, 0, 0],
          instanceCount: 15,
          distinctCallers: 12,
          semanticCoherence: 0.92,
          lastObservedAt: T1.toISOString(),
        },
        { env: OFF }
      )
    ).toEqual({ ok: false, reason: 'disabled' });

    expect(
      await promoteUserConcept(
        spyStore,
        UID,
        CORE_SEED_CONCEPTS,
        {
          label: 'sunday-meal-prep',
          domain: 'health',
          coreEntityType: 'habit_pattern',
          relations: [],
          prototypeEmbedding: [1, 0, 0],
          instanceCount: 4,
          distinctSessions: 3,
          semanticCoherence: 0.9,
          lastObservedAt: T1.toISOString(),
        },
        { env: OFF }
      )
    ).toEqual({ ok: false, reason: 'disabled' });

    expect(
      await mergeConcepts(
        spyStore,
        CORE_SEED_CONCEPTS,
        asConceptId('cnc_a'),
        asConceptId('cnc_b'),
        {
          env: OFF,
        }
      )
    ).toEqual({ ok: false, reason: 'disabled' });

    expect(
      await splitConcept(
        spyStore,
        CORE_SEED_CONCEPTS,
        asConceptId('cnc_core:daily-routine'),
        [
          { slug: 'sub-a', displayName: 'Sub A', description: 'Sub concept A.' },
          { slug: 'sub-b', displayName: 'Sub B', description: 'Sub concept B.' },
        ],
        { env: OFF }
      )
    ).toEqual({ ok: false, reason: 'disabled' });

    expect(
      await runWeeklyConceptEvolution(
        spyStore,
        {
          observations: [
            {
              label: 'morning-mobility',
              callerHash: 'caller_hash_1',
              sessionId: 'sess_1',
              domain: 'health',
              coreEntityType: 'habit_pattern',
              embedding: [1, 0, 0],
              observedAt: T1.toISOString(),
            },
          ],
        },
        OFF
      )
    ).toEqual({ ok: false, reason: 'disabled' });

    for (const fn of Object.values(spyStore)) {
      expect(fn).not.toHaveBeenCalled();
    }
  });
});
