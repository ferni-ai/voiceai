/**
 * PR 1.2 tests for idempotent, batched backfill from active dynamic_facts and world_facts
 * into canonical bogle_users/{uid}/facts with sourceRefs tracking, preserving validAt/invalidAt
 * and quote, and skipping forgotten / minor-care / crisis records.
 *
 * Fictional fixtures only: Sam Rivera, Mia, Biscuit, 555-0142, sam@example.com.
 */
import { describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);
const loggerSpies = vi.hoisted(() => {
  const mk = (level: string) =>
    vi.fn((...args: unknown[]) => {
      logCalls.push({ level, args });
    });
  return { info: mk('info'), warn: mk('warn'), error: mk('error'), debug: mk('debug') };
});

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const logger = {
    info: loggerSpies.info,
    warn: loggerSpies.warn,
    error: loggerSpies.error,
    debug: loggerSpies.debug,
    child: () => logger,
  };
  return { ...real, createLogger: () => logger };
});

const MODULE_INFO_SPY = loggerSpies.info;

import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { firestoreFactsBackfillPort } from '../../adapters/firestore/facts-backfill-store.js';
import { toClaim } from '../../facts/fact.js';
import { readCanonicalRecallFacts } from '../../recall/one-store-reader.js';
import { recallForTurn } from '../../recall/session-recall.js';
import { backfillUserFacts } from '../facts-backfill.js';

const NOW = new Date('2026-12-09T12:00:00.000Z');
const VALID_AT = '2026-10-01T12:00:00.000Z';
const FUTURE_INVALID = '2027-06-01T12:00:00.000Z';
const PAST_INVALID = '2026-09-01T12:00:00.000Z';

function seedUser(uid: string) {
  const fake = fakeFirestore();
  fake.docs.set(`bogle_users/${uid}`, { displayName: 'Sam Rivera' });
  fake.docs.set(`bogle_users/${uid}/memory_state/forgotten`, {
    topics: ['Larkspur'],
    generation: 1,
  });

  // Active dynamic_facts: should backfill with validAt, future invalidAt, quote, and sourceRefs.
  fake.docs.set(`bogle_users/${uid}/dynamic_facts/df-dog`, {
    entityName: 'Biscuit',
    key: 'breed',
    value: 'golden retriever',
    confidence: 0.9,
    extractedAt: VALID_AT,
    validAt: VALID_AT,
    invalidAt: FUTURE_INVALID,
    quote: 'Biscuit is my golden retriever',
    sessionId: 'call-sam-1',
  });
  // Forgotten by topic: must skip.
  fake.docs.set(`bogle_users/${uid}/dynamic_facts/df-forgotten`, {
    entityName: 'User',
    key: 'employer',
    value: 'Larkspur Oncology',
    confidence: 0.9,
    extractedAt: VALID_AT,
  });
  // Expired invalidAt: must skip.
  fake.docs.set(`bogle_users/${uid}/dynamic_facts/df-expired`, {
    entityName: 'User',
    key: 'goal',
    value: 'Expired goal',
    confidence: 0.9,
    extractedAt: VALID_AT,
    invalidAt: PAST_INVALID,
  });
  // Crisis-marked record: must skip.
  fake.docs.set(`bogle_users/${uid}/dynamic_facts/df-crisis`, {
    entityName: 'User',
    key: 'health',
    value: 'crisis note sentinel',
    sensitivity: 'crisis_locked',
    confidence: 0.9,
    extractedAt: VALID_AT,
  });

  // Active world_facts: should backfill with sourceRefs and caller quote.
  fake.docs.set(`bogle_users/${uid}/world_facts/wf-city`, {
    subject: 'self',
    subjectKind: 'self',
    attribute: 'location',
    value: 'Austin',
    validFrom: VALID_AT,
    validTo: null,
    observedAt: VALID_AT,
    confidence: 0.95,
    by: 'caller',
    source: { sessionId: 'call-sam-2', quote: 'I moved to Austin in October' },
  });
  // Closed world_fact: must skip.
  fake.docs.set(`bogle_users/${uid}/world_facts/wf-closed`, {
    subject: 'self',
    subjectKind: 'self',
    attribute: 'location',
    value: 'Denver',
    validFrom: PAST_INVALID,
    validTo: VALID_AT,
    observedAt: PAST_INVALID,
    confidence: 0.9,
    source: { sessionId: 'call-sam-0' },
  });

  return fake;
}

describe('backfillUserFacts idempotent batched backfill', () => {
  it('backfills active dynamic_facts and world_facts with sourceRefs, validAt/invalidAt, quote, and is idempotent on repeat', async () => {
    const startIdx = logCalls.length;
    const uid = 'u-sam-backfill';
    const fake = seedUser(uid);
    const port = firestoreFactsBackfillPort(fake.db);

    // A dry run counts what it would send and writes nothing
    const dry = await backfillUserFacts(uid, port, { batchSize: 1, now: NOW, dryRun: true });
    expect(dry).toMatchObject({ proposed: 2, written: 0, dryRun: true });
    expect([...fake.docs.keys()].some((p) => p.startsWith(`bogle_users/${uid}/facts/`))).toBe(
      false
    );

    const run1 = await backfillUserFacts(uid, port, { batchSize: 1, now: NOW });
    expect(run1).toMatchObject({
      scanned: 6,
      proposed: 2,
      written: 2,
      duplicates: 0,
      skippedForgotten: 1,
      skippedInactive: 2,
      skippedCrisis: 1,
      failed: 0,
      batches: 2,
      dryRun: false,
    });

    const storedEntries = [...fake.docs.entries()].filter(([p]) =>
      p.startsWith(`bogle_users/${uid}/facts/`)
    );
    expect(storedEntries).toHaveLength(2);

    const claims = storedEntries.map(([path, data]) => toClaim(path.split('/').pop()!, data));
    expect(claims.every((c) => c !== null)).toBe(true);

    const biscuit = claims.find((c) => c?.subjectId === 'entity:biscuit');
    expect(biscuit?.sourceRefs).toEqual(['dynamic_facts:df-dog']);
    expect(biscuit?.validFrom).toBe(VALID_AT);
    expect(biscuit?.validTo).toBe(FUTURE_INVALID);
    expect(biscuit?.provenanceSpan.quotePreview).toContain('Biscuit');
    expect(biscuit?.provenanceSpan.quoteHash).not.toBeNull();

    const austin = claims.find((c) => c?.attribute === 'city');
    expect(austin?.value).toBe('Austin');
    expect(austin?.sourceRefs).toEqual(['world_facts:wf-city']);
    expect(austin?.validFrom).toBe(VALID_AT);
    expect(austin?.provenanceSpan.speaker).toBe('caller');
    expect(austin?.provenanceSpan.quotePreview).toContain('Austin');

    // Second run: 100% idempotent, zero new writes, same exact canonical document count.
    const run2 = await backfillUserFacts(uid, port, { batchSize: 1, now: NOW });
    expect(run2.written).toBe(0);
    expect(run2.duplicates).toBe(2);
    const afterEntries = [...fake.docs.entries()].filter(([p]) =>
      p.startsWith(`bogle_users/${uid}/facts/`)
    );
    expect(afterEntries).toHaveLength(2);

    // Zero-PII backfill summary logs verified against module-level spy snapshot.
    const newLogs = logCalls.slice(startIdx);
    expect(MODULE_INFO_SPY).toBeDefined();
    expect(
      newLogs.some(
        (e) =>
          typeof e.args[0] === 'object' &&
          e.args[0] !== null &&
          (e.args[0] as Record<string, unknown>).event === 'FACTS_ONE_STORE_BACKFILL'
      )
    ).toBe(true);
    const serialized = JSON.stringify(newLogs);
    expect(serialized).not.toContain('Biscuit');
    expect(serialized).not.toContain('Larkspur');
    expect(serialized).not.toContain('crisis note sentinel');
  });

  it('fails closed for minor-care held, crisis-held, unreadable forgotten, and non-member users', async () => {
    const fakeMinor = seedUser('u-minor');
    fakeMinor.docs.set('minor_care_holds/u-minor', { held: true });
    const rMinor = await backfillUserFacts('u-minor', firestoreFactsBackfillPort(fakeMinor.db), {
      now: NOW,
    });
    expect(rMinor.skippedReason).toBe('minor_held');
    expect(rMinor.written).toBe(0);

    const fakeCrisis = seedUser('u-crisis');
    fakeCrisis.docs.set('bogle_users/u-crisis', { displayName: 'Sam Rivera', crisisHold: true });
    const rCrisis = await backfillUserFacts('u-crisis', firestoreFactsBackfillPort(fakeCrisis.db), {
      now: NOW,
    });
    expect(rCrisis.skippedReason).toBe('crisis_hold');
    expect(rCrisis.written).toBe(0);

    const fakeCorrupt = seedUser('u-corrupt');
    fakeCorrupt.docs.set('bogle_users/u-corrupt/memory_state/forgotten', {
      topics: 'not-an-array',
      generation: 'bad',
    });
    const rCorrupt = await backfillUserFacts(
      'u-corrupt',
      firestoreFactsBackfillPort(fakeCorrupt.db),
      { now: NOW }
    );
    expect(rCorrupt.skippedReason).toBe('forgotten_unreadable');
    expect(rCorrupt.written).toBe(0);

    const rAnon = await backfillUserFacts(
      'anon:guest-1',
      firestoreFactsBackfillPort(fakeMinor.db),
      {
        now: NOW,
      }
    );
    expect(rAnon.skippedReason).toBe('not_member');
  });
});

describe('a second backfill with ONE_STORE_FIDELITY on (verifier F1)', () => {
  const uid = 'u-sam-again';
  const path = `bogle_users/${uid}/dynamic_facts/df-said`;
  const said = { entityName: 'User', key: 'asked_to_remember', value: 'Mia starts school on Monday', confidence: 1, extractedAt: VALID_AT, sessionId: 'call-1' }; // prettier-ignore

  async function backfilledTwice(source: string, second: string) {
    const fake = fakeFirestore();
    fake.docs.set(`bogle_users/${uid}`, { displayName: 'Sam Rivera' });
    fake.docs.set(path, { ...said, source });
    const port = firestoreFactsBackfillPort(fake.db);
    await backfillUserFacts(uid, port, { now: NOW });
    vi.stubEnv('ONE_STORE_FIDELITY', second);
    const again = await backfillUserFacts(uid, port, { now: NOW });
    vi.unstubAllEnvs();
    const stored = [...fake.docs.entries()].filter(([p]) => p.includes('/facts/'));
    expect(stored).toHaveLength(1);
    expect(again).toMatchObject({ written: 0, duplicates: 1, failed: 0 });
    return toClaim('x', stored[0][1]);
  }

  it("turns the caller's own words, stored as inferred, into theirs", async () => {
    const claim = await backfilledTwice('caller_asserted', 'on');
    expect(claim).toMatchObject({ provenance: 'user_said', provenanceSpan: { speaker: 'caller' } });
  });

  it('leaves what was extracted as inferred', async () => {
    expect(await backfilledTwice('deep_extraction', 'on')).toMatchObject({
      provenance: 'inferred',
    });
  });

  it('flag off: stays inferred, as on main', async () => {
    expect(await backfilledTwice('caller_asserted', 'off')).toMatchObject({
      provenance: 'inferred',
    });
  });
});

describe("the caller's own people who share a persona's name", () => {
  const fact = (entityName: string, key: string, value: string) => ({ entityName, key, value, confidence: 0.9, extractedAt: VALID_AT, sessionId: 'call-1' }); // prettier-ignore

  async function held(env: Record<string, string>) {
    const uid = 'u-sam-namesakes';
    const fake = fakeFirestore();
    fake.docs.set(`bogle_users/${uid}`, { displayName: 'Sam Rivera' });
    const docs = {
      // Sam's aunt Maya, whose relation two extractions worded differently
      auntIs: fact('User', 'aunt', 'Maya'),
      auntIsToo: fact('Maya', 'niece_or_nephew', 'User'),
      auntDoes: fact('Maya', 'hobby', 'restores canoes'),
      // Nayan is only the persona, however an extractor filed him
      personaIs: fact('Nayan', 'relationship', 'acquaintance of user'),
      personaDoes: fact('Nayan', 'specialty', 'clock repair'),
      ferniIs: fact('User', 'brother', 'Ferni'),
      ferniDoes: fact('Ferni', 'hobby', 'fishing'),
    };
    for (const [id, d] of Object.entries(docs)) {
      fake.docs.set(`bogle_users/${uid}/dynamic_facts/${id}`, d);
    }
    await backfillUserFacts(uid, firestoreFactsBackfillPort(fake.db), { now: NOW, env });
    return [...fake.docs.entries()]
      .filter(([p]) => p.startsWith(`bogle_users/${uid}/facts/`))
      .map(([, d]) => String(d.value));
  }

  it("ONE_STORE_FIDELITY: keeps the aunt's facts, and still no persona's", async () => {
    const values = await held({ ONE_STORE_FIDELITY: 'on' });
    expect(values).toContain('hobby: restores canoes');
    expect(values.join('\n')).not.toMatch(/clock repair|fishing/);
  });

  it('off: refused by name alone, as on main', async () => {
    expect(await held({})).not.toContain('hobby: restores canoes');
  });
});

describe('facts a newer one replaced', () => {
  const uid = 'u-sam-history';
  const old = { entityName: 'User', key: 'employer', value: 'Larkspur Labs', confidence: 0.9, extractedAt: '2024-02-02T12:00:00.000Z', sessionId: 'c1' }; // prettier-ignore
  const now = { ...old, value: 'Juniper Health', extractedAt: '2024-05-20T12:00:00.000Z', sessionId: 'c2' }; // prettier-ignore

  async function recalled(env: Record<string, string>, extra: Record<string, unknown> = {}) {
    const fake = fakeFirestore();
    fake.docs.set(`bogle_users/${uid}`, { displayName: 'Sam Rivera' });
    fake.docs.set(`bogle_users/${uid}/dynamic_facts/a-new`, now);
    fake.docs.set(`bogle_users/${uid}/dynamic_facts/b-old`, { ...old, supersededAt: now.extractedAt, ...extra }); // prettier-ignore
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    await backfillUserFacts(uid, firestoreFactsBackfillPort(fake.db), { now: NOW });
    const docs = [...fake.docs.entries()]
      .filter(([p]) => p.startsWith(`bogle_users/${uid}/facts/`))
      .map(([p, data]) => ({ id: p.split('/').pop()!, data }));
    const { facts } = readCanonicalRecallFacts(docs, [], { nowMs: NOW.getTime() });
    const ask = (q: string) => recallForTurn({ facts, followUps: [] }, q).map((f) => f.value);
    vi.unstubAllEnvs();
    return { past: ask('who was my employer before?'), present: ask('who is my employer?') };
  }

  it('ONE_STORE_FIDELITY: recalled when asked about the past, never as what is true now', async () => {
    const { past, present } = await recalled({ ONE_STORE_FIDELITY: 'on' });
    expect(past).toContain('Larkspur Labs');
    expect(present).toEqual(['Juniper Health']);
  });

  it('an ended fact learned later than the current one never retires it', async () => {
    const later = { extractedAt: '2024-05-25T12:00:00.000Z', supersededAt: '2024-05-26T12:00:00.000Z' }; // prettier-ignore
    const { past, present } = await recalled({ ONE_STORE_FIDELITY: 'on' }, later);
    expect(present).toEqual(['Juniper Health']);
    expect(past).toContain('Larkspur Labs');
  });

  it('a fact the caller corrected is not kept, even as history', async () => {
    const { past } = await recalled({ ONE_STORE_FIDELITY: 'on' }, { correctedAt: VALID_AT });
    expect(past).toEqual(['Juniper Health']);
  });

  it.each<Record<string, string>>([{ ONE_STORE_FIDELITY: 'on' }, {}])(
    'a fact the caller asked to forget is never copied (%o)',
    async (env) => {
      const { past, present } = await recalled(env, {
        forgottenAt: VALID_AT,
        supersededAt: undefined,
      });
      expect(past).toEqual(['Juniper Health']);
      expect(present).toEqual(['Juniper Health']);
    }
  );

  it('off: dropped, as on main', async () => {
    expect((await recalled({})).past).toEqual(['Juniper Health']);
  });
});
