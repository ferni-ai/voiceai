/**
 * Bi-Temporal Memory Graph Consistency & Supersession Auditor
 *
 * Pure deterministic L1 verifier that inspects bi-temporal memory facts
 * (valid_from / valid_to, ingestion timestamp, supersession pointers, and
 * provenance) to detect overlapping interval contradictions, broken
 * supersession chains, invalid windows, and missing provenance.
 *
 * @module diagnostics/bitemporal-memory-auditor
 */

export interface BiTemporalFactInput {
  id: string;
  entity: string;
  attribute: string;
  value: string;
  validFrom: string;
  validTo?: string | null;
  ingestedAt: string;
  supersededBy?: string | null;
  provenanceSource?: string;
  confidence?: number;
}

interface BiTemporalFinding {
  code: string;
  severity: 'error' | 'warning';
  factId: string;
  relatedFactId?: string;
  message: string;
}

export interface BiTemporalAuditReport {
  status: 'consistent' | 'warnings_only' | 'contradictions_detected';
  totalFacts: number;
  activeFactCount: number;
  supersededFactCount: number;
  contradictionCount: number;
  duplicateActiveCount: number;
  danglingSupersessionCount: number;
  provenanceCoverage: number;
  errorCount: number;
  warningCount: number;
  findings: BiTemporalFinding[];
}

interface ParsedFact {
  fact: BiTemporalFactInput;
  fromMs: number;
  toMs: number;
  key: string;
  normValue: string;
}

function parseTimestampMs(raw: string): number | null {
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? null : ms;
}

function intervalsOverlap(a: ParsedFact, b: ParsedFact): boolean {
  return a.fromMs < b.toMs && b.fromMs < a.toMs;
}

function parseAndValidateFacts(
  facts: BiTemporalFactInput[],
  findings: BiTemporalFinding[]
): { parsed: ParsedFact[]; factIds: Set<string>; provenanceCount: number } {
  const parsed: ParsedFact[] = [];
  const factIds = new Set<string>();
  let provenanceCount = 0;

  for (const fact of facts) {
    if (factIds.has(fact.id)) {
      findings.push({
        code: 'DUPLICATE_FACT_ID',
        severity: 'error',
        factId: fact.id,
        message: `Duplicate fact id "${fact.id}" in bi-temporal graph.`,
      });
    }
    factIds.add(fact.id);

    const hasProvenance = Boolean(fact.provenanceSource && fact.provenanceSource.trim().length > 0);
    if (hasProvenance) {
      provenanceCount += 1;
    } else {
      findings.push({
        code: 'MISSING_PROVENANCE',
        severity: 'warning',
        factId: fact.id,
        message: `Fact "${fact.id}" is missing provenanceSource metadata.`,
      });
    }

    const fromMs = parseTimestampMs(fact.validFrom);
    const ingestedMs = parseTimestampMs(fact.ingestedAt);
    const toMs =
      fact.validTo !== undefined && fact.validTo !== null && fact.validTo.trim().length > 0
        ? parseTimestampMs(fact.validTo)
        : Number.POSITIVE_INFINITY;

    if (fromMs === null || ingestedMs === null || toMs === null || toMs < fromMs) {
      findings.push({
        code: 'INVALID_TIME_INTERVAL',
        severity: 'error',
        factId: fact.id,
        message: `Fact "${fact.id}" has invalid bi-temporal timestamps (validFrom="${fact.validFrom}", validTo="${fact.validTo ?? 'open'}").`,
      });
      continue;
    }

    parsed.push({
      fact,
      fromMs,
      toMs,
      key: `${fact.entity.trim().toLowerCase()}::${fact.attribute.trim().toLowerCase()}`,
      normValue: fact.value.trim().toLowerCase(),
    });
  }

  return { parsed, factIds, provenanceCount };
}

function auditSupersessionLinks(
  facts: BiTemporalFactInput[],
  factIds: Set<string>,
  findings: BiTemporalFinding[]
): { supersededCount: number; danglingCount: number } {
  let supersededCount = 0;
  let danglingCount = 0;

  for (const fact of facts) {
    const target = fact.supersededBy?.trim();
    if (!target) continue;
    supersededCount += 1;

    if (target === fact.id || !factIds.has(target)) {
      danglingCount += 1;
      findings.push({
        code: 'DANGLING_SUPERSESSION',
        severity: 'error',
        factId: fact.id,
        relatedFactId: target,
        message:
          target === fact.id
            ? `Fact "${fact.id}" cannot supersede itself.`
            : `Fact "${fact.id}" references missing superseding fact "${target}".`,
      });
    }
  }

  return { supersededCount, danglingCount };
}

function auditActiveOverlaps(
  parsed: ParsedFact[],
  findings: BiTemporalFinding[]
): { contradictionCount: number; duplicateActiveCount: number } {
  const activeByKey = new Map<string, ParsedFact[]>();
  for (const item of parsed) {
    if (item.fact.supersededBy && item.fact.supersededBy.trim().length > 0) continue;
    const list = activeByKey.get(item.key) ?? [];
    list.push(item);
    activeByKey.set(item.key, list);
  }

  let contradictionCount = 0;
  let duplicateActiveCount = 0;

  for (const group of activeByKey.values()) {
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const a = group[i];
        const b = group[j];
        if (!intervalsOverlap(a, b)) continue;

        if (a.normValue === b.normValue) {
          duplicateActiveCount += 1;
          findings.push({
            code: 'DUPLICATE_ACTIVE_FACT',
            severity: 'warning',
            factId: a.fact.id,
            relatedFactId: b.fact.id,
            message: `Active facts "${a.fact.id}" and "${b.fact.id}" duplicate "${a.fact.entity}.${a.fact.attribute}" over overlapping intervals.`,
          });
        } else {
          contradictionCount += 1;
          findings.push({
            code: 'TEMPORAL_CONTRADICTION',
            severity: 'error',
            factId: a.fact.id,
            relatedFactId: b.fact.id,
            message: `Conflicting active values ("${a.fact.value}" vs "${b.fact.value}") for "${a.fact.entity}.${a.fact.attribute}" over overlapping intervals.`,
          });
        }
      }
    }
  }

  return { contradictionCount, duplicateActiveCount };
}

export function auditBiTemporalMemoryGraph(facts: BiTemporalFactInput[]): BiTemporalAuditReport {
  const findings: BiTemporalFinding[] = [];
  const { parsed, factIds, provenanceCount } = parseAndValidateFacts(facts, findings);
  const { supersededCount, danglingCount } = auditSupersessionLinks(facts, factIds, findings);
  const { contradictionCount, duplicateActiveCount } = auditActiveOverlaps(parsed, findings);

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const provenanceCoverage =
    facts.length === 0 ? 1 : Math.round((provenanceCount / facts.length) * 1000) / 1000;

  const status: BiTemporalAuditReport['status'] =
    errorCount > 0 ? 'contradictions_detected' : warningCount > 0 ? 'warnings_only' : 'consistent';

  return {
    status,
    totalFacts: facts.length,
    activeFactCount: Math.max(0, facts.length - supersededCount),
    supersededFactCount: supersededCount,
    contradictionCount,
    duplicateActiveCount,
    danglingSupersessionCount: danglingCount,
    provenanceCoverage,
    errorCount,
    warningCount,
    findings,
  };
}
