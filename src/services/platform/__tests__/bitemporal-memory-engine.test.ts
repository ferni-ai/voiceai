/**
 * Tests for Bi-Temporal Memory Supersession & Provenance Engine
 */

import { describe, it, expect } from 'vitest';
import { evaluateBiTemporalMemory, type BiTemporalFactInput } from '../bitemporal-memory-engine.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 0, 1);

describe('evaluateBiTemporalMemory', () => {
  it('supersedes contradictory older facts and preserves provenance lineage', () => {
    const facts: BiTemporalFactInput[] = [
      {
        factId: 'f-city-old',
        entityId: 'user:1',
        predicate: 'home_city',
        value: 'Austin',
        validFromMs: T0,
        recordedAtMs: T0,
        confidence: 0.9,
        sourceKind: 'user_explicit',
      },
      {
        factId: 'f-city-new',
        entityId: 'user:1',
        predicate: 'home_city',
        value: 'Denver',
        validFromMs: T0 + 30 * DAY_MS,
        recordedAtMs: T0 + 30 * DAY_MS,
        confidence: 0.95,
        sourceKind: 'user_explicit',
      },
    ];

    const report = evaluateBiTemporalMemory({
      facts,
      query: { entityId: 'user:1', asOfValidMs: T0 + 45 * DAY_MS },
    });

    expect(report.status).toBe('superseded_conflicts');
    expect(report.activeFactsAtAsOf).toBe(1);
    expect(report.supersededFactCount).toBe(1);
    expect(report.contradictionsResolved).toHaveLength(1);
    expect(report.contradictionsResolved[0].resolution).toBe('superseded_prior');
    expect(report.provenanceChains).toEqual([
      { slotKey: 'user:1::home_city', factIds: ['f-city-old', 'f-city-new'] },
    ]);
    expect(report.hits).toHaveLength(1);
    expect(report.hits[0].factId).toBe('f-city-new');
    expect(report.hits[0].supersedesFactId).toBe('f-city-old');
  });

  it('supports point-in-time asOfRecordedMs rollback before later facts were learned', () => {
    const facts: BiTemporalFactInput[] = [
      {
        factId: 'f-role-1',
        entityId: 'user:2',
        predicate: 'job_title',
        value: 'Staff Engineer',
        validFromMs: T0,
        recordedAtMs: T0,
        confidence: 0.9,
        sourceKind: 'user_explicit',
      },
      {
        factId: 'f-role-2',
        entityId: 'user:2',
        predicate: 'job_title',
        value: 'Principal Engineer',
        validFromMs: T0 + 60 * DAY_MS,
        recordedAtMs: T0 + 60 * DAY_MS,
        confidence: 0.95,
        sourceKind: 'user_explicit',
      },
    ];

    const report = evaluateBiTemporalMemory({
      facts,
      query: {
        entityId: 'user:2',
        asOfValidMs: T0 + 15 * DAY_MS,
        asOfRecordedMs: T0 + 15 * DAY_MS,
      },
    });

    expect(report.status).toBe('consistent');
    expect(report.totalFactsIngested).toBe(1);
    expect(report.hits).toHaveLength(1);
    expect(report.hits[0].value).toBe('Staff Engineer');
  });

  it('retains higher-authority verified fact when lower-authority agent inference conflicts at same validity', () => {
    const facts: BiTemporalFactInput[] = [
      {
        factId: 'f-allergy-verified',
        entityId: 'user:3',
        predicate: 'allergy',
        value: 'peanuts',
        validFromMs: T0,
        recordedAtMs: T0,
        confidence: 0.95,
        sourceKind: 'tool_verified',
      },
      {
        factId: 'f-allergy-inferred',
        entityId: 'user:3',
        predicate: 'allergy',
        value: 'none',
        validFromMs: T0,
        recordedAtMs: T0 + DAY_MS,
        confidence: 0.6,
        sourceKind: 'agent_inferred',
      },
    ];

    const report = evaluateBiTemporalMemory({
      facts,
      query: { entityId: 'user:3', asOfValidMs: T0 + 5 * DAY_MS },
    });

    expect(report.contradictionsResolved[0].resolution).toBe('retained_prior_higher_authority');
    expect(report.hits[0].factId).toBe('f-allergy-verified');
    expect(report.hits[0].value).toBe('peanuts');
  });

  it('ranks hybrid dense + lexical + recency hits cleanly', () => {
    const facts: BiTemporalFactInput[] = [
      {
        factId: 'f-coffee',
        entityId: 'user:4',
        predicate: 'drink_preference',
        value: 'oat milk cortado espresso',
        validFromMs: T0 + 25 * DAY_MS,
        recordedAtMs: T0 + 25 * DAY_MS,
        confidence: 0.9,
        sourceKind: 'user_explicit',
        embedding: [0.95, 0.05, 0],
      },
      {
        factId: 'f-hobby',
        entityId: 'user:4',
        predicate: 'weekend_hobby',
        value: 'trail running mountains',
        validFromMs: T0,
        recordedAtMs: T0,
        confidence: 0.9,
        sourceKind: 'user_explicit',
        embedding: [0.05, 0.95, 0],
      },
    ];

    const report = evaluateBiTemporalMemory({
      facts,
      query: {
        entityId: 'user:4',
        queryText: 'espresso oat milk',
        queryEmbedding: [1, 0, 0],
        asOfValidMs: T0 + 26 * DAY_MS,
        topK: 2,
      },
    });

    expect(report.hits).toHaveLength(2);
    expect(report.hits[0].factId).toBe('f-coffee');
    expect(report.hits[0].combinedScore).toBeGreaterThan(report.hits[1].combinedScore);
  });
});
