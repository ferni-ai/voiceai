import { describe, expect, it } from 'vitest';
import { filterSupersededRecalls } from '../fact-validity-recall.js';
import { recallForTurn, type RecallSnapshot } from '../session-recall.js';

describe('filterSupersededRecalls', () => {
  const now = Date.parse('2026-12-14T18:00:00Z');

  it('drops closed facts on present-tense turns and keeps the newest fact per factKey', () => {
    const filtered = filterSupersededRecalls(
      [
        {
          id: 'old-job',
          factKey: 'user:employer',
          validAt: '2024-01-01T00:00:00Z',
          invalidAt: '2026-06-01T00:00:00Z',
        },
        {
          id: 'mid-job',
          factKey: 'user:employer',
          validAt: '2026-06-02T00:00:00Z',
          updatedAtMs: Date.parse('2026-06-02T00:00:00Z'),
        },
        {
          id: 'new-job',
          factKey: 'user:employer',
          validAt: '2026-11-01T00:00:00Z',
          updatedAtMs: Date.parse('2026-11-01T00:00:00Z'),
        },
        {
          id: 'dog',
          updatedAtMs: Date.parse('2025-05-01T00:00:00Z'),
        },
      ],
      'How is work going for me right now?',
      now
    );

    expect(filtered.map((x) => x.id).sort()).toEqual(['dog', 'new-job']);
  });

  it('keeps closed historical facts when the caller explicitly asks about the past', () => {
    const filtered = filterSupersededRecalls(
      [
        {
          id: 'old-city',
          validAt: '2022-01-01T00:00:00Z',
          invalidAt: '2025-01-01T00:00:00Z',
        },
      ],
      'Where did I live before?',
      now
    );

    expect(filtered.map((x) => x.id)).toEqual(['old-city']);
  });

  it('collapses a superseded duplicate on the hybrid path as well as the legacy one', () => {
    const older = {
      entity: 'User',
      key: 'employer',
      value: 'Acme',
      confidence: 0.9,
      factKey: 'user:employer',
      updatedAtMs: Date.parse('2026-01-01T00:00:00Z'),
    };
    const newer = { ...older, value: 'Globex', updatedAtMs: Date.parse('2026-11-01T00:00:00Z') };
    const snapshot: RecallSnapshot = { facts: [older, newer], followUps: [], insideJokes: [] };
    const turn = 'Tell me about my employer';
    const values = (hybridRrf: boolean) =>
      recallForTurn(snapshot, turn, new Set(), 4, 2, new Map(), {
        semantic: new Map(),
        now,
        hybridRrf,
      }).map((f) => f.value);

    expect(values(false)).toEqual(['Globex']);
    expect(values(true)).toEqual(['Globex']);
  });
});
