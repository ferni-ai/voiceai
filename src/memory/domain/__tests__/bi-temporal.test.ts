/**
 * Unit & recall integration tests for cardinality-aware bi-temporal memory supersession
 * (Domain 3.4, #6031).
 */
import { describe, expect, it } from 'vitest';

import { filterSupersededRecalls } from '../../recall/fact-validity-recall.js';
import { resolveBiTemporalRecalls } from '../bi-temporal.js';

const NOW = Date.parse('2026-12-21T12:00:00Z');

describe('resolveBiTemporalRecalls (memory/domain/bi-temporal)', () => {
  it('supersedes older singular mutable life-state facts on present-tense queries', () => {
    const items = [
      {
        id: 'emp-old',
        factKey: 'user:employer',
        value: 'Northstar Labs',
        updatedAtMs: Date.parse('2025-06-01T00:00:00Z'),
      },
      {
        id: 'emp-new',
        factKey: 'user:employer',
        value: 'Cedar Robotics',
        updatedAtMs: Date.parse('2026-11-01T00:00:00Z'),
      },
    ];

    const present = resolveBiTemporalRecalls(items, { pastQuery: false, now: NOW });
    expect(present.map((i) => i.id)).toEqual(['emp-new']);

    const historical = resolveBiTemporalRecalls(items, { pastQuery: true, now: NOW });
    expect(historical.map((i) => i.id)).toEqual(['emp-old', 'emp-new']);
  });

  it('preserves distinct multi-valued attributes (hobbies, friends, allergies) while deduping exact duplicates', () => {
    const items = [
      {
        id: 'h1',
        factKey: 'user:hobby',
        value: 'hiking',
        updatedAtMs: Date.parse('2026-01-01T00:00:00Z'),
      },
      {
        id: 'h2',
        factKey: 'user:hobby',
        value: 'piano',
        updatedAtMs: Date.parse('2026-06-01T00:00:00Z'),
      },
      {
        id: 'h1-dup',
        factKey: 'user:hobby',
        value: 'Hiking',
        updatedAtMs: Date.parse('2026-10-01T00:00:00Z'),
      },
    ];

    const resolved = resolveBiTemporalRecalls(items, { pastQuery: false, now: NOW });
    expect(resolved.map((i) => i.id).sort()).toEqual(['h1-dup', 'h2']);
  });

  it('protects conflicting immutable facts (birthday) instead of silently dropping the earlier claim', () => {
    const items = [
      {
        id: 'bday-1',
        factKey: 'user:birthday',
        value: '1991-04-12',
        updatedAtMs: Date.parse('2025-01-01T00:00:00Z'),
      },
      {
        id: 'bday-2',
        factKey: 'user:birthday',
        value: '1991-04-18',
        updatedAtMs: Date.parse('2026-11-01T00:00:00Z'),
      },
    ];

    const resolved = resolveBiTemporalRecalls(items, { pastQuery: false, now: NOW });
    expect(resolved.map((i) => i.id)).toEqual(['bday-1', 'bday-2']);
  });

  it('excludes closed facts (invalidAt <= now or validityState=past) unless pastQuery is true', () => {
    const items = [
      {
        id: 'closed',
        factKey: 'user:city',
        value: 'Portland',
        invalidAt: '2026-05-01T00:00:00Z',
        updatedAtMs: Date.parse('2025-01-01T00:00:00Z'),
      },
      {
        id: 'active',
        factKey: 'user:city',
        value: 'Denver',
        validAt: '2026-05-02T00:00:00Z',
        updatedAtMs: Date.parse('2026-05-02T00:00:00Z'),
      },
    ];

    const present = resolveBiTemporalRecalls(items, { pastQuery: false, now: NOW });
    expect(present.map((i) => i.id)).toEqual(['active']);

    const past = resolveBiTemporalRecalls(items, { pastQuery: true, now: NOW });
    expect(past.map((i) => i.id)).toEqual(['closed', 'active']);
  });
});

describe('MEMORY_BI_TEMPORAL flag gating in filterSupersededRecalls', () => {
  const hobbies = [
    { id: 'h1', factKey: 'user:hobby', value: 'hiking', updatedAtMs: 1000 },
    { id: 'h2', factKey: 'user:hobby', value: 'piano', updatedAtMs: 2000 },
  ];

  it('keeps legacy single-winner collapse when MEMORY_BI_TEMPORAL is off (default)', () => {
    const legacy = filterSupersededRecalls(hobbies, 'what do I like doing?', NOW, {});
    expect(legacy.map((i) => i.id)).toEqual(['h2']);
  });

  it('preserves multi-valued attributes and historical facts when MEMORY_BI_TEMPORAL is on', () => {
    const biTemporal = filterSupersededRecalls(hobbies, 'what do I like doing?', NOW, {
      MEMORY_BI_TEMPORAL: 'on',
    });
    expect(biTemporal.map((i) => i.id)).toEqual(['h1', 'h2']);
  });
});
