/**
 * Privacy & purity invariant tests for Concept Lattice evolution:
 * - Module-level logger spy snapshot taken at module load time BEFORE Vitest
 *   `clearMocks`, proving per-module non-vacuous spy hits (>= 1 hit on EVERY
 *   module handle: evolution, promotion, merge-split, store) AND zero PII leaks.
 * - Static `memory-purity` invariant: zero `@google-cloud/firestore`,
 *   `firebase-admin`, or `firestore-utils` imports outside `adapters/`.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';

interface RecordedLogEntry {
  readonly module: string;
  readonly level: string;
  readonly args: readonly unknown[];
}

interface SpyLoggerHandle {
  readonly module: string;
  readonly debug: ReturnType<typeof vi.fn>;
  readonly info: ReturnType<typeof vi.fn>;
  readonly warn: ReturnType<typeof vi.fn>;
  readonly error: ReturnType<typeof vi.fn>;
}

const loggerHarness = vi.hoisted(() => {
  const entries: RecordedLogEntry[] = [];
  const createdLoggers: SpyLoggerHandle[] = [];
  const makeMethod = (module: string, level: string) =>
    vi.fn((...args: unknown[]) => {
      entries.push({ module, level, args });
    });
  return { entries, createdLoggers, makeMethod };
});

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: (opts?: { module?: string } | string) => {
    const module = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
    const handle: SpyLoggerHandle = {
      module,
      debug: loggerHarness.makeMethod(module, 'debug'),
      info: loggerHarness.makeMethod(module, 'info'),
      warn: loggerHarness.makeMethod(module, 'warn'),
      error: loggerHarness.makeMethod(module, 'error'),
    };
    loggerHarness.createdLoggers.push(handle);
    return handle;
  },
}));

import { firestoreOntologyConceptStore } from '../adapters/firestore/concept-store.js';
import { CORE_SEED_CONCEPTS } from '../domain/core-seed-concepts.js';
import { asConceptId } from '../domain/primitives.js';
import type { ConceptObservation } from '../use-cases/concept-clustering.js';
import { runWeeklyConceptEvolution } from '../use-cases/concept-evolution.js';
import { mergeConcepts, splitConcept } from '../use-cases/concept-merge-split.js';
import { promoteGlobalConcept } from '../use-cases/concept-promotion.js';

// Snapshot taken at module load time BEFORE any beforeEach / Vitest clearMocks runs.
const MODULE_LOAD_LOGGER_SNAPSHOT: readonly SpyLoggerHandle[] = [...loggerHarness.createdLoggers];

const ON = { ONTOLOGY_CONCEPT_EVOLUTION: 'on' };
const T1 = new Date('2026-12-09T10:00:00.000Z');
const T2 = new Date('2026-12-09T11:00:00.000Z');
const T3 = new Date('2026-12-09T12:00:00.000Z');
const BLOCKED_PII = ['Sam Rivera', 'Mia', 'Biscuit'];

function makeObservations(label: string, callerCount: number): ConceptObservation[] {
  return Array.from({ length: callerCount }, (_, idx) => ({
    label,
    callerHash: `caller_hash_${idx + 1}`,
    sessionId: `sess_${idx + 1}`,
    domain: 'health',
    coreEntityType: 'habit_pattern',
    embedding: [0.7, 0.7, 0],
    observedAt: T1.toISOString(),
    parentConceptIds: [asConceptId('cnc_core:daily-routine')],
  }));
}

function handleHits(h: SpyLoggerHandle): number {
  return (
    h.debug.mock.calls.length +
    h.info.mock.calls.length +
    h.warn.mock.calls.length +
    h.error.mock.calls.length
  );
}

beforeEach(() => {
  loggerHarness.entries.length = 0;
});

describe('module-level logger spy snapshot (zero PII + per-module non-vacuous hits) & memory-purity', () => {
  it('captures >= 1 hit on EVERY module logger handle with zero PII leaked across all paths', async () => {
    const requiredModules = [
      'ontology-concept-evolution',
      'ontology-concept-promotion',
      'ontology-concept-merge-split',
      'ontology-concept-store',
    ];
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.length).toBeGreaterThanOrEqual(4);
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.map((h) => h.module)).toEqual(
      expect.arrayContaining(requiredModules)
    );

    vi.clearAllMocks();

    const fake = fakeFirestore();
    const store = firestoreOntologyConceptStore(fake.db);
    const SENTINELS = [
      'Sam Rivera',
      'Mia',
      'Biscuit',
      '555-0142',
      'sam@example.com',
      'SENTINEL_QUOTE_TEXT',
      'SENTINEL_CORRUPT_CONCEPT',
    ];

    // 1. Promotion rejections (PII + k-anonymity) -> hits ontology-concept-promotion
    await promoteGlobalConcept(
      store,
      CORE_SEED_CONCEPTS,
      {
        label: 'sam@example.com',
        displayName: 'Sam Rivera Routine',
        description: 'Quote "SENTINEL_QUOTE_TEXT" from Mia and Biscuit at 555-0142',
        domain: 'general',
        coreEntityType: 'habit_pattern',
        relations: [],
        prototypeEmbedding: [1, 0, 0],
        instanceCount: 15,
        distinctCallers: 12,
        semanticCoherence: 0.95,
        lastObservedAt: T1.toISOString(),
      },
      { at: T1, env: ON, blockedPiiTerms: BLOCKED_PII }
    );
    await promoteGlobalConcept(
      store,
      CORE_SEED_CONCEPTS,
      {
        label: 'evening-reading',
        domain: 'general',
        coreEntityType: 'habit_pattern',
        relations: [],
        prototypeEmbedding: [0.7, 0.7, 0],
        instanceCount: 8,
        distinctCallers: 5,
        semanticCoherence: 0.9,
        lastObservedAt: T1.toISOString(),
      },
      { at: T1, env: ON }
    );

    // 2. Weekly evolution -> hits ontology-concept-evolution + promotion
    await runWeeklyConceptEvolution(
      store,
      {
        observations: makeObservations('evening-reading', 10),
        at: T2,
        blockedPiiTerms: BLOCKED_PII,
      },
      ON
    );

    // 3. Explicit mergeConcepts + splitConcept (with PII terms in options) -> hits ontology-concept-merge-split
    const cA = await promoteGlobalConcept(
      store,
      CORE_SEED_CONCEPTS,
      {
        label: 'morning-walk-a',
        domain: 'health',
        coreEntityType: 'habit_pattern',
        relations: [],
        prototypeEmbedding: [0.99, 0.1, 0],
        instanceCount: 12,
        distinctCallers: 11,
        semanticCoherence: 0.92,
        lastObservedAt: T1.toISOString(),
      },
      { at: T1, env: ON, blockedPiiTerms: BLOCKED_PII }
    );
    const cB = await promoteGlobalConcept(
      store,
      CORE_SEED_CONCEPTS,
      {
        label: 'morning-walk-b',
        domain: 'health',
        coreEntityType: 'habit_pattern',
        relations: [],
        prototypeEmbedding: [0.99, 0.12, 0],
        instanceCount: 20,
        distinctCallers: 12,
        semanticCoherence: 0.93,
        lastObservedAt: T1.toISOString(),
      },
      { at: T1, env: ON, blockedPiiTerms: BLOCKED_PII }
    );
    if (!cA.ok || !cB.ok) throw new Error('setup failed');

    const merged = await mergeConcepts(
      store,
      [...CORE_SEED_CONCEPTS, cA.concept, cB.concept],
      cA.concept.id,
      cB.concept.id,
      { at: T2, env: ON, blockedPiiTerms: BLOCKED_PII }
    );
    expect(merged.ok).toBe(true);
    if (!merged.ok) throw new Error('merge failed');

    const split = await splitConcept(
      store,
      [...CORE_SEED_CONCEPTS, merged.winner, merged.loser],
      merged.winner.id,
      [
        { slug: 'brisk-walk', displayName: 'Brisk Walk', description: 'Fast-paced morning walk.' },
        {
          slug: 'nature-stroll',
          displayName: 'Nature Stroll',
          description: 'Calm outdoor stroll.',
        },
      ],
      { at: T3, env: ON, blockedPiiTerms: BLOCKED_PII }
    );
    expect(split.ok).toBe(true);

    // 4. Corrupt doc read -> hits ontology-concept-store
    fake.docs.set('ontology_mkb/epochs/epoch_1/cnc_corrupt_1', {
      v: 99,
      displayName: 'SENTINEL_CORRUPT_CONCEPT',
      description: 'Sam Rivera 555-0142',
    });
    expect(await store.getGlobalConcept(asConceptId('cnc_corrupt_1'), 1)).toBeNull();

    // Per-module non-vacuous spy hit assertion on EVERY handle in the module-load snapshot!
    for (const moduleName of requiredModules) {
      const handle = MODULE_LOAD_LOGGER_SNAPSHOT.find((h) => h.module === moduleName);
      expect(handle, `missing logger snapshot for ${moduleName}`).toBeDefined();
      if (handle) {
        expect(
          handleHits(handle),
          `expected >= 1 spy hit for ${moduleName}`
        ).toBeGreaterThanOrEqual(1);
      }
    }

    const totalHits = MODULE_LOAD_LOGGER_SNAPSHOT.reduce((sum, h) => sum + handleHits(h), 0);
    expect(loggerHarness.entries.length).toBe(totalHits);

    const serialized = JSON.stringify(loggerHarness.entries);
    for (const sentinel of SENTINELS) {
      expect(serialized).not.toContain(sentinel);
    }
  });

  it('enforces static memory-purity: zero Firestore imports outside src/memory/ontology/adapters/', () => {
    const ontologyRoot = join(__dirname, '..');
    const walkProductionTs = (dir: string, out: string[] = []): string[] => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          if (entry !== '__tests__') walkProductionTs(full, out);
        } else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts')) {
          out.push(full);
        }
      }
      return out;
    };

    const forbidden = /@google-cloud\/firestore|firebase-admin|firestore-utils/;
    const importers = walkProductionTs(ontologyRoot)
      .filter((file) => forbidden.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(ontologyRoot.length + 1))
      .sort();

    expect(importers.length).toBeGreaterThan(0);
    expect(importers.every((file) => file.startsWith('adapters/firestore/'))).toBe(true);
    expect(importers).toContain('adapters/firestore/concept-store.ts');
    expect(importers).toContain('adapters/firestore/entity-store.ts');
    expect(importers).toContain('adapters/firestore/graph-store.ts');
    expect(importers).toContain('adapters/firestore/prediction-store.ts');
  });
});
