import { beforeEach, describe, expect, it, vi } from 'vitest';

const logSpy = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => logSpy,
  getLogger: () => logSpy,
}));

import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { buildProvenanceSpan } from '../../domain/provenance.js';
import { proposeFact } from '../../writer/memory-writer.js';
import { FACT_VERSION_V1 } from '../fact.js';
import { getCurrentFacts } from '../facts-store.js';

const V1_ONLY = { MEMORY_FACTS: 'on', ONTOLOGY_CLAIM_V2: 'off' };
const V2_ON = { MEMORY_FACTS: 'on', ONTOLOGY_CLAIM_V2: 'on' };
const T0 = new Date('2026-10-01T12:00:00.000Z');
const T1 = new Date('2026-10-10T12:00:00.000Z');
const T2 = new Date('2026-10-20T12:00:00.000Z');

const EXPECTED_V1_KEYS = [
  'attribute',
  'confidence',
  'forgottenAt',
  'lastConfirmedAt',
  'learnedAt',
  'provenance',
  'retiredAt',
  'sensitive',
  'source',
  'sourceEpisodeId',
  'subjectId',
  'supersededBy',
  'v',
  'validFrom',
  'validTo',
  'value',
];

const setup = () => {
  const fake = fakeFirestore();
  fake.docs.set('bogle_users/u1', { displayName: 'Sam Rivera' });
  return fake;
};

describe('ONTOLOGY_CLAIM_V2 flag-off byte-identical v1 parity', () => {
  beforeEach(() => {
    logSpy.info.mockClear();
    logSpy.warn.mockClear();
    logSpy.error.mockClear();
    logSpy.debug.mockClear();
  });

  it('writes exact v1 document schema (16 keys, v=1) and v1 ProposeResult across add/noop/update/history', async () => {
    const { db, docs } = setup();

    const add = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Austin',
        validFrom: T1.toISOString(),
        source: 'manual',
        provenance: 'user_said',
        sourceKey: 'v1:1',
        at: T1,
      },
      V1_ONLY
    );
    expect(add.ok).toBe(true);
    if (!add.ok) throw new Error('expected add');
    expect(add).not.toHaveProperty('agmOp');
    expect(add.fact.v).toBe(FACT_VERSION_V1);

    const storedAdd = docs.get(`bogle_users/u1/facts/${add.fact.id}`) as Record<string, unknown>;
    expect(Object.keys(storedAdd).sort()).toEqual(EXPECTED_V1_KEYS);
    expect(storedAdd.v).toBe(1);

    const noop = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'austin',
        source: 'manual',
        provenance: 'user_said',
        sourceKey: 'v1:2',
        at: T2,
      },
      V1_ONLY
    );
    expect(noop.ok && noop.op).toBe('noop');
    expect(noop).not.toHaveProperty('agmOp');

    const late = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Denver',
        validFrom: T0.toISOString(),
        source: 'manual',
        provenance: 'user_said',
        sourceKey: 'v1:3',
        at: T2,
      },
      V1_ONLY
    );
    expect(late.ok && late.op).toBe('history');

    const update = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'city',
        value: 'Portland',
        validFrom: T2.toISOString(),
        source: 'manual',
        provenance: 'user_said',
        sourceKey: 'v1:4',
        at: T2,
      },
      V1_ONLY
    );
    expect(update.ok && update.op).toBe('update');

    // Every stored document under flag-off has exact 16 v1 keys and v=1
    const factDocs = [...docs.entries()].filter(([k]) => k.startsWith('bogle_users/u1/facts/'));
    expect(factDocs).toHaveLength(3);
    for (const [, doc] of factDocs) {
      expect(Object.keys(doc as Record<string, unknown>).sort()).toEqual(EXPECTED_V1_KEYS);
      expect((doc as Record<string, unknown>).v).toBe(1);
    }

    // V2-only attributes are rejected while flag is off
    const v2Attr = await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'money_note',
        value: 'Saves monthly',
        source: 'manual',
        provenance: 'user_said',
        sourceKey: 'v1:5',
        at: T2,
      },
      V1_ONLY
    );
    expect(v2Attr).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('Log-privacy spy: zero values, names, quotes, or scopes ever logged', () => {
  beforeEach(() => {
    logSpy.info.mockClear();
    logSpy.warn.mockClear();
    logSpy.error.mockClear();
    logSpy.debug.mockClear();
  });

  it('logs only ids, sources, and outcomes across every v2 path and unreadable docs', async () => {
    const { db, docs } = setup();
    docs.set('bogle_users/u1/memory_profile/forgotten', {
      topics: ['secret-vault'],
    });
    docs.set('bogle_users/u1/facts/corrupt-doc', {
      v: 2,
      value: 'Sam Rivera confidential-leak-token',
    });

    const callerSpan = (quote: string, turnId: string) =>
      buildProvenanceSpan({
        speaker: 'caller',
        sourceKind: 'voice_turn',
        sessionId: 'sess-privacy-1',
        turnId,
        utteredAt: T0.toISOString(),
        charSpan: [0, quote.length],
        quote,
        kind: 'evidence',
      });

    // 1. EXP
    await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:sam-rivera',
        attribute: 'city',
        value: 'Austin',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'priv:1',
        at: T0,
        provenanceSpan: callerSpan('Sam Rivera lives in Austin with Biscuit.', 't1'),
      },
      V2_ON
    );
    // 2. DUP
    await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:sam-rivera',
        attribute: 'city',
        value: 'Austin',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'priv:2',
        at: T1,
        provenanceSpan: callerSpan('Still in Austin at sam@example.com.', 't2'),
      },
      V2_ON
    );
    // 3. Quarantine (callee)
    await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:sam-rivera',
        attribute: 'city',
        value: 'Seattle',
        source: 'live_tool',
        provenance: 'inferred',
        sourceKey: 'priv:3',
        at: T1,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'callee',
          sourceKind: 'voice_turn',
          sessionId: 'errand-9',
          turnId: 't3',
          utteredAt: T1.toISOString(),
          quote: 'Callee claims Seattle office.',
          kind: 'evidence',
        }),
      },
      V2_ON
    );
    // 4. Quarantine (R5 phone)
    await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:mia',
        attribute: 'phone',
        value: '+15550199999',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'priv:4',
        at: T1,
        provenanceSpan: callerSpan('Mia number is 555-019-9999.', 't4'),
      },
      V2_ON
    );
    // 5. Ungrounded rejection
    await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:mia',
        attribute: 'employer',
        value: 'Northstar Labs',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'priv:5',
        at: T1,
      },
      V2_ON
    );
    // 6. Persona rejection
    await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'pet',
        value: 'Biscuit',
        source: 'after_call',
        provenance: 'persona_canon',
        sourceKey: 'priv:6',
        at: T1,
      },
      V2_ON
    );
    // 7. Forgotten rejection
    await proposeFact(
      db,
      'u1',
      {
        subjectId: 'self',
        attribute: 'other',
        value: 'Has a secret-vault key',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'priv:7',
        at: T1,
        provenanceSpan: callerSpan('My secret-vault key is hidden.', 't7'),
      },
      V2_ON
    );
    // 8. CON retract
    await proposeFact(
      db,
      'u1',
      {
        subjectId: 'person:sam-rivera',
        attribute: 'city',
        value: 'Austin',
        action: 'retract',
        source: 'after_call',
        provenance: 'user_said',
        sourceKey: 'priv:8',
        at: T2,
        provenanceSpan: callerSpan('Never lived in Austin.', 't8'),
      },
      V2_ON
    );
    // 9. Read including corrupt-doc triggers facts-store warn
    await getCurrentFacts(db, 'u1', undefined, undefined, V2_ON);

    const allCalls = [
      ...logSpy.info.mock.calls,
      ...logSpy.warn.mock.calls,
      ...logSpy.error.mock.calls,
      ...logSpy.debug.mock.calls,
    ];
    expect(allCalls.length).toBeGreaterThanOrEqual(8);

    const serialized = JSON.stringify(allCalls);
    const forbidden = [
      'Sam Rivera',
      'sam-rivera',
      'Mia',
      'Biscuit',
      'Austin',
      'Seattle',
      'Northstar',
      '5550199999',
      '555-019-9999',
      'example.com',
      'secret-vault',
      'confidential-leak-token',
      'Never lived',
      'Callee claims',
      'callee_errand',
    ];
    for (const token of forbidden) {
      expect(serialized).not.toContain(token);
    }
  });
});
