import { describe, expect, it } from 'vitest';
import { auditBiTemporalMemoryGraph } from '../bitemporal-memory-auditor.js';

describe('auditBiTemporalMemoryGraph', () => {
  it('marks non-overlapping superseded facts with full provenance as consistent', () => {
    const report = auditBiTemporalMemoryGraph([
      {
        id: 'fact-1',
        entity: 'user:seth',
        attribute: 'city',
        value: 'Boston',
        validFrom: '2024-01-01T00:00:00Z',
        validTo: '2025-06-01T00:00:00Z',
        ingestedAt: '2024-01-02T00:00:00Z',
        supersededBy: 'fact-2',
        provenanceSource: 'call:101',
      },
      {
        id: 'fact-2',
        entity: 'user:seth',
        attribute: 'city',
        value: 'San Francisco',
        validFrom: '2025-06-01T00:00:00Z',
        validTo: null,
        ingestedAt: '2025-06-02T00:00:00Z',
        provenanceSource: 'call:204',
      },
    ]);

    expect(report.status).toBe('consistent');
    expect(report.activeFactCount).toBe(1);
    expect(report.supersededFactCount).toBe(1);
    expect(report.contradictionCount).toBe(0);
    expect(report.provenanceCoverage).toBe(1);
  });

  it('detects temporal contradictions between overlapping active values', () => {
    const report = auditBiTemporalMemoryGraph([
      {
        id: 'fact-a',
        entity: 'user:alex',
        attribute: 'employer',
        value: 'Acme Corp',
        validFrom: '2025-01-01T00:00:00Z',
        validTo: null,
        ingestedAt: '2025-01-05T00:00:00Z',
        provenanceSource: 'call:12',
      },
      {
        id: 'fact-b',
        entity: 'user:alex',
        attribute: 'employer',
        value: 'Globex',
        validFrom: '2025-03-01T00:00:00Z',
        validTo: null,
        ingestedAt: '2025-03-02T00:00:00Z',
        provenanceSource: 'call:19',
      },
    ]);

    expect(report.status).toBe('contradictions_detected');
    expect(report.contradictionCount).toBe(1);
    expect(report.findings.map((f) => f.code)).toContain('TEMPORAL_CONTRADICTION');
  });

  it('flags invalid time intervals and dangling supersession pointers', () => {
    const report = auditBiTemporalMemoryGraph([
      {
        id: 'fact-bad-window',
        entity: 'user:sam',
        attribute: 'role',
        value: 'Founder',
        validFrom: '2026-05-01T00:00:00Z',
        validTo: '2026-04-01T00:00:00Z',
        ingestedAt: '2026-05-02T00:00:00Z',
        supersededBy: 'missing-fact-99',
        provenanceSource: 'call:44',
      },
    ]);

    expect(report.status).toBe('contradictions_detected');
    expect(report.danglingSupersessionCount).toBe(1);
    expect(report.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining(['INVALID_TIME_INTERVAL', 'DANGLING_SUPERSESSION'])
    );
  });

  it('returns warnings_only for missing provenance and duplicate overlapping active facts', () => {
    const report = auditBiTemporalMemoryGraph([
      {
        id: 'fact-dup-1',
        entity: 'user:maya',
        attribute: 'pet',
        value: 'Luna',
        validFrom: '2025-01-01T00:00:00Z',
        ingestedAt: '2025-01-01T00:00:00Z',
      },
      {
        id: 'fact-dup-2',
        entity: 'user:maya',
        attribute: 'pet',
        value: 'luna',
        validFrom: '2025-02-01T00:00:00Z',
        ingestedAt: '2025-02-01T00:00:00Z',
        provenanceSource: 'call:88',
      },
    ]);

    expect(report.status).toBe('warnings_only');
    expect(report.duplicateActiveCount).toBe(1);
    expect(report.provenanceCoverage).toBe(0.5);
    expect(report.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining(['MISSING_PROVENANCE', 'DUPLICATE_ACTIVE_FACT'])
    );
  });
});
