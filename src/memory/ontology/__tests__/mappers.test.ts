/**
 * Bidirectional mapper tests for PR 2.4 (`world_facts`, `life_data`, `mind_model`, `activity`).
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam.rivera@example.com).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const loggerState = vi.hoisted(() => {
  const calls: Array<{ level: string; args: unknown[] }> = [];
  const modules: string[] = [];
  const make = (level: string) =>
    vi.fn((...args: unknown[]) => {
      calls.push({ level, args });
    });
  const spy = {
    debug: make('debug'),
    info: make('info'),
    warn: make('warn'),
    error: make('error'),
  };
  const createLoggerSpy = vi.fn((opts?: { module?: string } | string) => {
    modules.push(typeof opts === 'string' ? opts : (opts?.module ?? 'unknown'));
    return spy;
  });
  return { calls, modules, spy, createLoggerSpy };
});

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: loggerState.createLoggerSpy,
}));

import {
  activityToOntology,
  lifeDataToOntology,
  mindModelToOntology,
  ontologyToActivity,
  ontologyToLifeData,
  ontologyToMindModel,
  ontologyToWorldFact,
  worldFactToOntology,
  type ActivityLedgerRecord,
  type LifeDataRecordInput,
  type MindModelRecord,
  type WorldFactRecord,
} from '../index.js';

// Snapshot before Vitest clearMocks runs so module-load logger registrations stay observable.
const MODULE_LOAD_LOGGER_SNAPSHOT = {
  createLoggerCallCount: loggerState.createLoggerSpy.mock.calls.length,
  registeredModules: [...loggerState.modules],
};

const ON = { ONTOLOGY_MAPPERS: 'on' };
const OFF = { ONTOLOGY_MAPPERS: 'off' };
const UID = 'u-sam-rivera';
const NOW = new Date('2026-10-15T12:00:00.000Z');

const PII_NEEDLES = [
  'Sam Rivera',
  'Mia',
  'Biscuit',
  '555-0142',
  'sam.rivera@example.com',
  'nursing school',
  'dad estate dispute',
  'Portland Move',
  'Half Marathon',
  'Autumn Trip',
  'Walking Biscuit',
  'layoff rumors',
  'Saturday works better',
] as const;

function assertZeroPiiLogged(minCalls: number): void {
  expect(loggerState.calls.length).toBeGreaterThanOrEqual(minCalls);
  const dumped = JSON.stringify(loggerState.calls);
  for (const pii of PII_NEEDLES) {
    expect(dumped).not.toContain(pii);
  }
}

describe('PR 2.4 bidirectional mappers', () => {
  beforeEach(() => {
    loggerState.calls.length = 0;
  });

  afterEach(() => {
    if (loggerState.calls.length > 0) {
      assertZeroPiiLogged(1);
    }
  });

  it('is a zero-side-effect no-op across all 4 mappers when ONTOLOGY_MAPPERS is off', () => {
    const wf: WorldFactRecord = {
      id: 'wf-1',
      subject: 'Mia',
      subjectKind: 'person',
      subjectKey: 'person:mia',
      attribute: 'event',
      value: 'Mia starts nursing school',
      eventDate: '2026-11-01',
      observedAt: '2026-10-14T10:00:00.000Z',
      validFrom: '2026-10-14T10:00:00.000Z',
      validTo: null,
      confidence: 0.9,
      source: { kind: 'turn', sessionId: 's-1', quote: 'Mia starts nursing school next month' },
    };
    const ld: LifeDataRecordInput = {
      kind: 'budget',
      record: {
        id: 'b-1',
        userId: UID,
        name: 'Portland Move',
        totalBudget: 4000,
        spent: 500,
        remaining: 3500,
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-10T00:00:00.000Z',
      },
    };
    const mm: MindModelRecord = {
      userId: UID,
      version: 1,
      calls: 4,
      toldFerni: [],
      patterns: [],
      sensitivities: [],
      updatedAt: '2026-10-14T00:00:00.000Z',
    };
    const act: ActivityLedgerRecord = {
      id: 'act-1',
      v: 1,
      kind: 'call',
      subject: { name: 'Mia' },
      asked: { at: '2026-10-14T10:00:00.000Z', sessionId: 's-1' },
      state: 'asked',
      links: {},
      source: 'voice',
      revision: 1,
      createdAt: '2026-10-14T10:00:00.000Z',
      updatedAt: '2026-10-14T10:00:00.000Z',
    };

    expect(worldFactToOntology(UID, wf, { now: NOW }, OFF)).toEqual({
      ok: false,
      reason: 'disabled',
    });
    expect(lifeDataToOntology(UID, ld, OFF)).toEqual({ ok: false, reason: 'disabled' });
    expect(mindModelToOntology(UID, mm, OFF)).toEqual({ ok: false, reason: 'disabled' });
    expect(activityToOntology(UID, act, OFF)).toEqual({ ok: false, reason: 'disabled' });
    expect(loggerState.calls).toHaveLength(0);
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.createLoggerCallCount).toBeGreaterThanOrEqual(4);
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.registeredModules).toEqual(
      expect.arrayContaining([
        'ontology-map-world-facts',
        'ontology-map-life-data',
        'ontology-map-mind-model',
        'ontology-map-activity',
      ])
    );
  });

  it('round-trips world_facts retaining dated events as hyperedges, verbatim quotes, and avoided threads', () => {
    const eventFact: WorldFactRecord = {
      id: 'wf-ev-1',
      subject: 'Mia',
      subjectKind: 'person',
      subjectKey: 'person:mia',
      relation: 'sister',
      attribute: 'event',
      value: 'Mia graduates from nursing school',
      eventDate: '2026-11-20',
      observedAt: '2026-10-14T10:00:00.000Z',
      validFrom: '2026-10-14T10:00:00.000Z',
      validTo: null,
      confidence: 0.92,
      by: 'caller',
      source: {
        kind: 'turn',
        sessionId: 'sess-sam-1',
        quote: 'Mia graduates from nursing school on November 20th and Biscuit is coming.',
      },
    };

    const fwd = worldFactToOntology(
      UID,
      eventFact,
      { now: NOW, callerTimeZone: 'America/New_York' },
      ON
    );
    expect(fwd.ok).toBe(true);
    if (!fwd.ok) return;
    expect(fwd.bundle.eventHyperedge?.lifecycle).toBe('upcoming');
    expect(fwd.bundle.eventHyperedge?.cueTrigger?.fireAt).toBe('2026-11-20T12:00:00.000Z');
    expect(fwd.bundle.claim?.provenance.quotePreview).toContain(
      'Mia graduates from nursing school'
    );
    expect(fwd.bundle.claim?.provenance.quoteHash).toMatch(/^sha256_[a-f0-9]{20}$/);

    const rev = ontologyToWorldFact(fwd.bundle, ON);
    expect(rev.ok).toBe(true);
    if (!rev.ok) return;
    expect(rev.fact.eventDate).toBe('2026-11-20');
    expect(rev.fact.source.quote).toBe(eventFact.source.quote);
    expect(rev.fact.relation).toBe('sister');

    const avoidFact: WorldFactRecord = {
      id: 'wf-avoid-1',
      subject: 'Sam Rivera',
      subjectKind: 'self',
      subjectKey: 'self',
      attribute: 'thread',
      value: 'avoid: dad estate dispute',
      observedAt: '2026-10-14T11:00:00.000Z',
      validFrom: '2026-10-14T11:00:00.000Z',
      validTo: null,
      confidence: 0.95,
      source: { kind: 'summary', sessionId: 'sess-sam-2' },
    };
    const fwdAvoid = worldFactToOntology(UID, avoidFact, { now: NOW }, ON);
    expect(fwdAvoid.ok).toBe(true);
    if (!fwdAvoid.ok) return;
    expect(fwdAvoid.bundle.avoidedTopic?.callerAvoidance.avoided).toBe(true);
    const revAvoid = ontologyToWorldFact(fwdAvoid.bundle, ON);
    expect(revAvoid.ok && revAvoid.fact.value).toBe('avoid: dad estate dispute');
    assertZeroPiiLogged(2);
  });

  it('round-trips all 4 LifeDataStore record kinds and rejects raw bank transaction docs', () => {
    const records: LifeDataRecordInput[] = [
      {
        kind: 'milestone',
        record: {
          id: 'ms-1',
          userId: UID,
          name: 'Portland Move',
          category: 'home',
          targetDate: '2027-04-01',
          status: 'planning',
          budget: 6500,
          notes: 'Park nearby for Biscuit',
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-10T00:00:00.000Z',
        },
      },
      {
        kind: 'goal',
        record: {
          id: 'g-1',
          userId: UID,
          title: 'Half Marathon',
          category: 'health',
          timeframe: 'annual',
          startDate: '2026-09-01T00:00:00.000Z',
          targetDate: '2027-03-15',
          status: 'on-track',
          progressPercent: 45,
          targetValue: 13.1,
          currentValue: 6,
          unit: 'miles',
          notes: 'Trail runs',
          createdAt: '2026-09-01T00:00:00.000Z',
          updatedAt: '2026-10-12T00:00:00.000Z',
        },
      },
      {
        kind: 'retirement',
        record: {
          id: 'ret-1',
          userId: UID,
          targetAge: 62,
          currentAge: 38,
          style: 'cozy',
          monthlyIncomeGoal: 5500,
          currentSavings: 185000,
          savingsProgress: 31,
          createdAt: '2026-08-01T00:00:00.000Z',
          updatedAt: '2026-10-12T00:00:00.000Z',
        },
      },
      {
        kind: 'budget',
        record: {
          id: 'bgt-1',
          userId: UID,
          name: 'Autumn Trip',
          totalBudget: 2400,
          spent: 600,
          remaining: 1800,
          linkedMilestoneId: 'ms-1',
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-12T00:00:00.000Z',
        },
      },
    ];

    for (const input of records) {
      const fwd = lifeDataToOntology(UID, input, ON);
      expect(fwd.ok).toBe(true);
      if (!fwd.ok) continue;
      expect(fwd.projection.rawTransactionDocsCopied).toBe(0);
      if (input.kind === 'milestone') expect(fwd.projection.hyperedges).toHaveLength(1);
      if (input.kind === 'goal') expect(fwd.projection.edges[0]?.predicate).toBe('commits_to');
      const rev = ontologyToLifeData(fwd.projection, ON);
      expect(rev.ok).toBe(true);
      if (rev.ok) expect(rev.record).toEqual(input);
    }

    const polluted = {
      kind: 'budget',
      record: {
        id: 'bgt-bad',
        userId: UID,
        name: 'Bad',
        totalBudget: 100,
        spent: 10,
        remaining: 90,
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-02T00:00:00.000Z',
        bankTransactions: [{ id: 'tx-1', amount: 42.5 }],
      },
    } as unknown as LifeDataRecordInput;
    expect(lifeDataToOntology(UID, polluted, ON)).toEqual({
      ok: false,
      reason: 'forbidden_raw_transactions',
    });
    assertZeroPiiLogged(5);
  });

  it('round-trips mind_model patterns, sensitivities, toldFerni, rejected, and current state', () => {
    const model: MindModelRecord = {
      userId: UID,
      version: 1,
      calls: 9,
      toldFerni: [{ topic: 'Prefers concise morning check-ins', at: '2026-10-05T08:00:00.000Z' }],
      patterns: [
        {
          key: 'walk-biscuit-resets',
          kind: 'coping',
          statement: 'Walking Biscuit resets Sam Rivera after tense standups',
          moments: [
            { sessionId: 's-1', at: '2026-10-01T17:00:00.000Z', cue: 'took Biscuit out' },
            { sessionId: 's-2', at: '2026-10-10T17:30:00.000Z', cue: 'long park walk' },
          ],
          contradictions: 0,
          confidence: 0.88,
          lastSeen: '2026-10-10T17:30:00.000Z',
        },
      ],
      current: {
        state: 'preparing for product launch',
        at: '2026-10-14T09:00:00.000Z',
        until: '2026-10-21T09:00:00.000Z',
      },
      sensitivities: [
        {
          topic: 'layoff rumors',
          how: 'do not probe unless raised',
          at: '2026-10-11T09:00:00.000Z',
        },
      ],
      rejected: [{ key: 'early-bird', statement: 'Loves 5am meetings' }],
      rejectedSensitivities: ['commute'],
      updatedAt: '2026-10-14T09:00:00.000Z',
    };

    const fwd = mindModelToOntology(UID, model, ON);
    expect(fwd.ok).toBe(true);
    if (!fwd.ok) return;
    expect(fwd.projection.patternClaims[0]?.epistemicState).toBe('corroborated');
    expect(fwd.projection.patternEdges[0]?.predicate).toBe('mitigates');
    expect(fwd.projection.sensitivityTopics[0]?.callerAvoidance.avoided).toBe(true);

    const rev = ontologyToMindModel(fwd.projection, ON);
    expect(rev.ok).toBe(true);
    if (rev.ok) expect(rev.model).toEqual(model);
    assertZeroPiiLogged(1);
  });

  it('round-trips activity ledger records with callee speech quarantined and emits zero-PII logs', () => {
    const act: ActivityLedgerRecord = {
      id: 'act-mia-2',
      v: 1,
      kind: 'call',
      subject: { name: 'Mia', contactId: 'c-mia-1', relationship: 'sister' },
      asked: {
        at: '2026-10-14T15:00:00.000Z',
        sessionId: 'sess-sam-3',
        words: 'Call Mia at 555-0142 about brunch',
      },
      state: 'scheduled',
      scheduledFor: '2026-10-16T18:00:00.000Z',
      outcome: {
        status: 'confirmed',
        summary: 'Left voicemail and texted confirmation',
        theySaid: 'Saturday works better for sam.rivera@example.com',
        actionItems: ['Confirm patio table'],
      },
      links: { contactId: 'c-mia-1' },
      source: 'voice',
      revision: 2,
      createdAt: '2026-10-14T15:00:00.000Z',
      updatedAt: '2026-10-14T15:10:00.000Z',
    };

    const fwd = activityToOntology(UID, act, ON);
    expect(fwd.ok).toBe(true);
    if (!fwd.ok) return;
    expect(fwd.projection.commitEdge.predicate).toBe('commits_to');
    expect(fwd.projection.hyperedge.cueTrigger?.fireAt).toBe('2026-10-16T18:00:00.000Z');
    expect(fwd.projection.quarantinedCalleeClaim?.epistemicState).toBe('quarantined');
    expect(fwd.projection.quarantinedCalleeClaim?.provenance.speaker).toBe('callee');

    const rev = ontologyToActivity(fwd.projection, ON);
    expect(rev.ok).toBe(true);
    if (rev.ok) expect(rev.activity).toEqual(act);
    assertZeroPiiLogged(1);
  });
});
