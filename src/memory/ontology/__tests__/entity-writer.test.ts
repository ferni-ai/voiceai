/**
 * Integration & unit tests for src/memory/ontology/{use-cases/entity-writer,adapters/firestore/entity-store}.ts:
 * - ONTOLOGY_CORE flag-off strict no-op (0 store reads/writes)
 * - Full CRUD across all 10 CoreEntityTypes via Firestore adapter over fakeFirestore
 * - Unicode-safe resolution (Cyrillic, Arabic, CJK, diacritics) through Firestore persistence
 * - Transactional merge-with-redirect (`mergedIntoId`), path compression, redirect resolution,
 *   cycle guard, max-hop guard, and idempotency
 * - Log-privacy spy test: zero names, aliases, openLabels, values, or quotes ever reach logs
 * - Static memory-purity test: zero @google-cloud/firestore imports outside adapters/
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';

const logEntries = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);

vi.mock('../../../utils/safe-logger.js', () => {
  const record =
    (level: string) =>
    (...args: unknown[]) => {
      logEntries.push({ level, args });
    };
  return {
    createLogger: () => ({
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    }),
  };
});

import {
  CORE_ENTITY_TYPES,
  MAX_REDIRECT_HOPS,
  ONTOLOGY_SCHEMA_VERSION,
  asClaimId,
  asConceptId,
  asEntityId,
  createDefaultSalienceState,
  firestoreOntologyEntityStore,
  mergeEntities,
  ontologyCoreEnabled,
  resolveEntityByName,
  resolveEntityRedirect,
  updateEntity,
  upsertEntity,
  type CoreEntityType,
  type OntologyEntityStore,
} from '../index.js';

const ON = { ONTOLOGY_CORE: 'on' };
const OFF = { ONTOLOGY_CORE: 'off' };
const UID = 'u-sam-rivera';
const T1 = new Date('2026-12-09T10:00:00.000Z');
const T2 = new Date('2026-12-09T11:00:00.000Z');
const T3 = new Date('2026-12-09T12:00:00.000Z');

function liveFirestore() {
  const fake = fakeFirestore();
  fake.docs.set(`bogle_users/${UID}`, { displayName: 'Sam Rivera' });
  const store = firestoreOntologyEntityStore(fake.db);
  return { ...fake, store };
}

beforeEach(() => {
  logEntries.length = 0;
});

describe('ONTOLOGY_CORE flag-off no-op & safety gates', () => {
  it('defaults to off and performs zero store reads/writes when off', async () => {
    expect(ontologyCoreEnabled({})).toBe(false);
    expect(ontologyCoreEnabled(OFF)).toBe(false);
    expect(ontologyCoreEnabled(ON)).toBe(true);

    const spyStore: OntologyEntityStore = {
      getById: vi.fn(),
      getByCanonicalKey: vi.fn(),
      listByUser: vi.fn(),
      runTransaction: vi.fn(),
    };

    expect(
      await upsertEntity(spyStore, UID, { type: 'person', canonicalName: 'Mia' }, OFF)
    ).toEqual({ ok: false, reason: 'disabled' });
    expect(await updateEntity(spyStore, UID, asEntityId('ent_1'), { aliases: ['M'] }, OFF)).toEqual(
      { ok: false, reason: 'disabled' }
    );
    expect(
      await mergeEntities(spyStore, UID, asEntityId('ent_1'), asEntityId('ent_2'), { env: OFF })
    ).toEqual({ ok: false, reason: 'disabled' });
    expect(await resolveEntityRedirect(spyStore, UID, asEntityId('ent_1'), OFF)).toEqual({
      status: 'disabled',
    });
    expect(await resolveEntityByName(spyStore, UID, 'person', 'Mia', { env: OFF })).toBeNull();

    expect(spyStore.getById).not.toHaveBeenCalled();
    expect(spyStore.getByCanonicalKey).not.toHaveBeenCalled();
    expect(spyStore.listByUser).not.toHaveBeenCalled();
    expect(spyStore.runTransaction).not.toHaveBeenCalled();
  });

  it('refuses non-member IDs and erased/erasing accounts without writing', async () => {
    const { store, docs, stats } = liveFirestore();
    const badResults = await Promise.all(
      ['anonymous', 'anon:sess1', 'onbehalf:call1', ''].map((badUid) =>
        upsertEntity(store, badUid, { type: 'person', canonicalName: 'Mia' }, ON)
      )
    );
    for (const r of badResults) expect(r).toEqual({ ok: false, reason: 'not_member' });

    docs.set(`bogle_users/${UID}`, { displayName: 'Sam Rivera', erasing: true });
    expect(await upsertEntity(store, UID, { type: 'person', canonicalName: 'Mia' }, ON)).toEqual({
      ok: false,
      reason: 'erased',
    });

    docs.delete(`bogle_users/${UID}`);
    expect(await upsertEntity(store, UID, { type: 'person', canonicalName: 'Mia' }, ON)).toEqual({
      ok: false,
      reason: 'erased',
    });
    expect(stats.writes).toBe(0);
  });
});

describe('entity CRUD, Unicode resolution & openLabels over Firestore adapter', () => {
  it('creates and reads back all 19 CoreEntityTypes under bogle_users/{uid}/ontology_entities', async () => {
    const { store, docs } = liveFirestore();
    const fixtures: ReadonlyArray<[CoreEntityType, string]> = [
      ['self', 'Sam Rivera'],
      ['person', 'Mia'],
      ['organization', 'Northwind Health'],
      ['place', 'Austin'],
      ['event', 'Spring Half Marathon'],
      ['goal', 'Run a half marathon'],
      ['commitment', 'Call Mia on Sunday'],
      ['value', 'Family presence'],
      ['habit_pattern', 'Evening stretch'],
      ['artifact', 'Quarterly Deck'],
      ['project', 'Ferni Ontology v2'],
      ['preference', 'Morning deep work'],
      ['decision', 'Move to async standups'],
      ['skill', 'Systems architecture'],
      ['stressor_trigger', 'Back-to-back afternoon meetings'],
      ['health_metric', 'Sleep duration 6h'],
      ['financial_account', 'Vanguard Index Fund'],
      ['belief_boundary', 'No work Slack after 8pm'],
      ['pet', 'Biscuit'],
    ];

    const results = await Promise.all(
      fixtures.map(([type, canonicalName]) =>
        upsertEntity(
          store,
          UID,
          {
            type,
            canonicalName,
            openLabels: [
              {
                label: 'core-test-label',
                conceptId: null,
                confidence: 0.85,
                evidenceClaimIds: [asClaimId('clm_1')],
                addedAt: T1.toISOString(),
              },
            ],
            at: T1,
          },
          ON
        )
      )
    );
    for (let i = 0; i < fixtures.length; i++) {
      const res = results[i];
      const fixture = fixtures[i];
      if (!res || !fixture) throw new Error('missing fixture result');
      expect(res.ok, fixture[0]).toBe(true);
      if (res.ok) {
        expect(res.op).toBe('created');
        expect(docs.has(`bogle_users/${UID}/ontology_entities/${res.entity.id}`)).toBe(true);
      }
    }

    const listed = await store.listByUser(UID);
    expect(listed).toHaveLength(CORE_ENTITY_TYPES.length);
  });

  it('resolves Cyrillic, Arabic, CJK, and diacritic Latin names cleanly and idempotently', async () => {
    const { store } = liveFirestore();
    const names = ['Ольга Петрова', 'محمد العلي', '李明', 'José García'];
    const createdAll = await Promise.all(
      names.map((name) =>
        upsertEntity(store, UID, { type: 'person', canonicalName: name, at: T1 }, ON)
      )
    );
    for (let i = 0; i < names.length; i++) {
      expect(createdAll[i]?.ok, names[i]).toBe(true);
    }

    // Re-upserting diacritic-stripped "Jose Garcia" updates "José García" rather than duplicating
    const updated = await upsertEntity(
      store,
      UID,
      {
        type: 'person',
        canonicalName: 'Jose Garcia',
        aliases: ['Pepe'],
        at: T2,
      },
      ON
    );
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.op).toBe('updated');
      expect(updated.entity.canonicalName).toBe('José García');
      expect(updated.entity.salience.mentionCount).toBe(2);
      expect(updated.entity.aliases).toContain('Pepe');
    }

    // Arabic with harakat resolves to the same entity stored without harakat
    const arabicResolved = await resolveEntityByName(store, UID, 'person', 'مُحَمَّد العلي', {
      env: ON,
    });
    expect(arabicResolved?.canonicalName).toBe('محمد العلي');

    const cyrillicResolved = await resolveEntityByName(store, UID, 'person', 'ольга петрова', {
      env: ON,
    });
    expect(cyrillicResolved?.canonicalName).toBe('Ольга Петрова');

    const cjkResolved = await resolveEntityByName(store, UID, 'person', '李明', { env: ON });
    expect(cjkResolved?.canonicalName).toBe('李明');
  });

  it('rejects junk strings (#1920) and persona canon (#4799) before any transaction', async () => {
    const { store, stats } = liveFirestore();
    const junkInputs = ['Thursday', 'tomorrow', 'she', 'they', '9', 'Unknown Person', 'play music'];
    const junkResults = await Promise.all(
      junkInputs.map((bad) =>
        upsertEntity(store, UID, { type: 'person', canonicalName: bad, at: T1 }, ON)
      )
    );
    for (let i = 0; i < junkInputs.length; i++) {
      const r = junkResults[i];
      expect(r?.ok, junkInputs[i]).toBe(false);
      if (r && !r.ok) expect(r.reason).toBe('junk');
    }

    const ferniRes = await upsertEntity(
      store,
      UID,
      { type: 'person', canonicalName: 'Ferni', statedRelation: 'friend', at: T1 },
      ON
    );
    expect(ferniRes).toEqual({ ok: false, reason: 'persona', junkReason: 'persona' });

    const bareMaya = await upsertEntity(
      store,
      UID,
      { type: 'person', canonicalName: 'Maya', at: T1 },
      ON
    );
    expect(bareMaya).toEqual({ ok: false, reason: 'persona', junkReason: 'persona' });
    expect(stats.writes).toBe(0);

    // Caller's real sister named Maya IS allowed
    const sisterMaya = await upsertEntity(
      store,
      UID,
      { type: 'person', canonicalName: 'Maya', statedRelation: 'sister', at: T1 },
      ON
    );
    expect(sisterMaya.ok).toBe(true);
  });
});

describe('transactional merge-with-redirect, redirect resolution & cycle guard', () => {
  it('merges duplicate entities non-destructively, compresses redirect chains, and redirects subsequent writes', async () => {
    const { store } = liveFirestore();

    const r1 = await upsertEntity(
      store,
      UID,
      {
        type: 'person',
        canonicalName: 'my sister',
        openLabels: [
          {
            label: 'family-support',
            conceptId: null,
            confidence: 0.7,
            evidenceClaimIds: [asClaimId('clm_a')],
            addedAt: T1.toISOString(),
          },
        ],
        sourceRefs: ['dynamic_facts:df_sis'],
        at: T1,
      },
      ON
    );
    const r2 = await upsertEntity(
      store,
      UID,
      {
        type: 'person',
        canonicalName: 'Mia',
        openLabels: [
          {
            label: 'family-support',
            conceptId: asConceptId('cnc_core:family'),
            confidence: 0.9,
            evidenceClaimIds: [asClaimId('clm_b')],
            addedAt: T2.toISOString(),
          },
        ],
        externalUris: [
          {
            uri: 'uri:contacts:ios:mia',
            provider: 'contacts',
            linkedAt: T2.toISOString(),
            confidence: 1,
          },
        ],
        at: T2,
      },
      ON
    );
    const r3 = await upsertEntity(
      store,
      UID,
      { type: 'person', canonicalName: 'Mia Rivera', at: T2 },
      ON
    );
    if (!r1.ok || !r2.ok || !r3.ok) throw new Error('setup failed');

    // Step 1: merge "my sister" (r1) -> "Mia" (r2)
    const m1 = await mergeEntities(store, UID, r1.entity.id, r2.entity.id, { at: T2, env: ON });
    expect(m1.ok).toBe(true);
    if (!m1.ok) throw new Error('m1 failed');
    expect(m1.op).toBe('merged');
    expect(m1.loser.mergedIntoId).toBe(r2.entity.id);
    expect(m1.winner.mergedFromIds).toContain(r1.entity.id);
    expect(m1.winner.aliases).toContain('my sister');
    expect(m1.winner.openLabels[0]).toMatchObject({
      label: 'family-support',
      conceptId: asConceptId('cnc_core:family'),
      confidence: 0.9,
      evidenceClaimIds: [asClaimId('clm_b'), asClaimId('clm_a')],
    });
    expect(m1.winner.salience.mentionCount).toBe(2);

    // Repeating same merge is idempotent noop
    const m1Again = await mergeEntities(store, UID, r1.entity.id, r2.entity.id, {
      at: T2,
      env: ON,
    });
    expect(m1Again.ok && m1Again.op).toBe('noop');

    // Step 2: merge "Mia" (r2) -> "Mia Rivera" (r3) compresses r1 -> r3 as well
    const m2 = await mergeEntities(store, UID, r2.entity.id, r3.entity.id, { at: T3, env: ON });
    expect(m2.ok).toBe(true);
    if (!m2.ok) throw new Error('m2 failed');
    expect(m2.repointedIds).toEqual([r1.entity.id]);
    expect(m2.winner.mergedFromIds).toEqual(expect.arrayContaining([r1.entity.id, r2.entity.id]));

    // Redirect resolution from r1 resolves directly to r3 in 1 hop after path compression
    const redir = await resolveEntityRedirect(store, UID, r1.entity.id, ON);
    expect(redir.status).toBe('resolved');
    if (redir.status === 'resolved') {
      expect(redir.entity.id).toBe(r3.entity.id);
      expect(redir.hops).toBe(1);
    }

    // Lookup by old name "my sister" resolves to canonical winner "Mia Rivera"
    const byOldName = await resolveEntityByName(store, UID, 'person', 'my sister', { env: ON });
    expect(byOldName?.id).toBe(r3.entity.id);

    // Updating old loser ID transparently updates canonical winner
    const patched = await updateEntity(store, UID, r1.entity.id, { aliases: ['Mimi'], at: T3 }, ON);
    expect(patched.ok).toBe(true);
    if (patched.ok) {
      expect(patched.entity.id).toBe(r3.entity.id);
      expect(patched.redirectedFromId).toBe(r1.entity.id);
    }

    // Active listing excludes merged losers by default
    const active = await store.listByUser(UID);
    expect(active.map((e) => e.id)).toEqual([r3.entity.id]);
  });

  it('refuses same-entity merge, self-as-loser merge, and cycle-creating merges', async () => {
    const { store } = liveFirestore();
    const selfRes = await upsertEntity(
      store,
      UID,
      { type: 'self', canonicalName: 'Sam Rivera', at: T1 },
      ON
    );
    const a = await upsertEntity(store, UID, { type: 'person', canonicalName: 'Mia', at: T1 }, ON);
    const b = await upsertEntity(
      store,
      UID,
      { type: 'person', canonicalName: 'Mia Rivera', at: T1 },
      ON
    );
    if (!selfRes.ok || !a.ok || !b.ok) throw new Error('setup failed');

    expect(await mergeEntities(store, UID, a.entity.id, a.entity.id, { env: ON })).toEqual({
      ok: false,
      reason: 'same_entity',
    });
    expect(await mergeEntities(store, UID, selfRes.entity.id, a.entity.id, { env: ON })).toEqual({
      ok: false,
      reason: 'cannot_merge_self',
    });

    // Merge A -> B, then attempt reverse merge B -> A (would create cycle!)
    const ab = await mergeEntities(store, UID, a.entity.id, b.entity.id, { at: T2, env: ON });
    expect(ab.ok).toBe(true);
    const reverse = await mergeEntities(store, UID, b.entity.id, a.entity.id, { at: T3, env: ON });
    expect(reverse).toEqual({ ok: false, reason: 'redirect_cycle' });
  });

  it('detects pre-existing redirect cycles and enforces MAX_REDIRECT_HOPS safely', async () => {
    const { store, docs } = liveFirestore();
    const nowIso = T1.toISOString();
    const makeRaw = (name: string, key: string, mergedIntoId: string | null) => ({
      v: ONTOLOGY_SCHEMA_VERSION,
      userId: UID,
      type: 'person',
      canonicalKey: key,
      canonicalName: name,
      aliases: [],
      searchTokens: [name.toLowerCase()],
      conceptIds: [],
      openLabels: [],
      domains: ['people'],
      sensitivity: 'ordinary',
      externalUris: [],
      embedding: null,
      salience: createDefaultSalienceState(nowIso),
      mergedIntoId,
      mergedFromIds: [],
      sourceRefs: [],
      createdAt: nowIso,
      updatedAt: nowIso,
      forgottenAt: null,
    });

    // Plant a 2-node redirect cycle: ent_cyc_a -> ent_cyc_b -> ent_cyc_a
    docs.set(
      `bogle_users/${UID}/ontology_entities/ent_cyc_a`,
      makeRaw('Sam Rivera', 'person:sam-a', 'ent_cyc_b')
    );
    docs.set(
      `bogle_users/${UID}/ontology_entities/ent_cyc_b`,
      makeRaw('Sam Rivera', 'person:sam-b', 'ent_cyc_a')
    );

    const cycleRes = await resolveEntityRedirect(store, UID, asEntityId('ent_cyc_a'), ON);
    expect(cycleRes.status).toBe('cycle_detected');
    if (cycleRes.status === 'cycle_detected') {
      expect(cycleRes.cycleAtId).toBe(asEntityId('ent_cyc_a'));
    }

    // Plant a chain longer than MAX_REDIRECT_HOPS
    const total = MAX_REDIRECT_HOPS + 3;
    for (let i = 0; i < total; i++) {
      const next = i + 1 < total ? `ent_hop_${i + 1}` : null;
      docs.set(
        `bogle_users/${UID}/ontology_entities/ent_hop_${i}`,
        makeRaw(`Person ${i}`, `person:hop-${i}`, next)
      );
    }
    const hopRes = await resolveEntityRedirect(store, UID, asEntityId('ent_hop_0'), ON);
    expect(hopRes.status).toBe('max_hops_exceeded');
  });
});

describe('log-privacy spy (zero names, values, or quotes in logs)', () => {
  it('never logs entity names, aliases, labels, values, or quotes across all code paths', async () => {
    const { store, docs } = liveFirestore();
    const SENTINELS = [
      'SENTINEL_SAM_RIVERA',
      'SENTINEL_ALIAS_MIMI',
      'sentinel-secret-label',
      'SENTINEL_CORRUPT_NAME',
      'SENTINEL_BAD_QUOTE_555_0142',
    ];

    // 1. Valid create + update + merge
    const a = await upsertEntity(
      store,
      UID,
      {
        type: 'person',
        canonicalName: 'SENTINEL_SAM_RIVERA',
        aliases: ['SENTINEL_ALIAS_MIMI'],
        openLabels: [
          {
            label: 'sentinel-secret-label',
            conceptId: null,
            confidence: 0.9,
            evidenceClaimIds: [asClaimId('clm_s1')],
            addedAt: T1.toISOString(),
          },
        ],
        at: T1,
      },
      ON
    );
    const b = await upsertEntity(store, UID, { type: 'person', canonicalName: 'Mia', at: T1 }, ON);
    if (!a.ok || !b.ok) throw new Error('setup failed');
    await mergeEntities(store, UID, a.entity.id, b.entity.id, { at: T2, env: ON });

    // 2. Rejected junk proposal
    await upsertEntity(store, UID, { type: 'person', canonicalName: 'Thursday', at: T2 }, ON);

    // 3. Corrupted stored Firestore doc containing sensitive sentinel strings
    docs.set(`bogle_users/${UID}/ontology_entities/ent_corrupt`, {
      v: 99,
      canonicalName: 'SENTINEL_CORRUPT_NAME',
      quotePreview: 'SENTINEL_BAD_QUOTE_555_0142',
    });
    expect(await store.getById(UID, asEntityId('ent_corrupt'))).toBeNull();

    // 4. Redirect cycle warning
    docs.set(`bogle_users/${UID}/ontology_entities/ent_c1`, {
      v: ONTOLOGY_SCHEMA_VERSION,
      userId: UID,
      type: 'person',
      canonicalKey: 'person:sentinel-c1',
      canonicalName: 'SENTINEL_SAM_RIVERA',
      aliases: [],
      searchTokens: ['sentinel'],
      conceptIds: [],
      openLabels: [],
      domains: ['people'],
      sensitivity: 'ordinary',
      externalUris: [],
      embedding: null,
      salience: createDefaultSalienceState(T1.toISOString()),
      mergedIntoId: 'ent_c2',
      mergedFromIds: [],
      sourceRefs: [],
      createdAt: T1.toISOString(),
      updatedAt: T1.toISOString(),
      forgottenAt: null,
    });
    docs.set(`bogle_users/${UID}/ontology_entities/ent_c2`, {
      v: ONTOLOGY_SCHEMA_VERSION,
      userId: UID,
      type: 'person',
      canonicalKey: 'person:sentinel-c2',
      canonicalName: 'SENTINEL_SAM_RIVERA',
      aliases: [],
      searchTokens: ['sentinel'],
      conceptIds: [],
      openLabels: [],
      domains: ['people'],
      sensitivity: 'ordinary',
      externalUris: [],
      embedding: null,
      salience: createDefaultSalienceState(T1.toISOString()),
      mergedIntoId: 'ent_c1',
      mergedFromIds: [],
      sourceRefs: [],
      createdAt: T1.toISOString(),
      updatedAt: T1.toISOString(),
      forgottenAt: null,
    });
    await resolveEntityRedirect(store, UID, asEntityId('ent_c1'), ON);

    expect(logEntries.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(logEntries);
    for (const sentinel of SENTINELS) {
      expect(serialized).not.toContain(sentinel);
    }
  });
});

describe('Clean Architecture memory-purity invariant', () => {
  const ONTOLOGY_ROOT = join(__dirname, '..');

  function walkProductionTs(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry !== '__tests__') walkProductionTs(full, out);
      } else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts')) {
        out.push(full);
      }
    }
    return out;
  }

  it('forbids Firestore and vendor SDK imports outside adapters/', () => {
    const files = walkProductionTs(ONTOLOGY_ROOT);
    const forbidden = /@google-cloud\/firestore|firebase-admin|firestore-utils/;
    const firestoreImporters: string[] = [];

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      if (forbidden.test(content)) {
        firestoreImporters.push(file.slice(ONTOLOGY_ROOT.length + 1));
      }
    }

    expect(firestoreImporters.length).toBeGreaterThan(0);
    expect(firestoreImporters.every((file) => file.startsWith('adapters/firestore/'))).toBe(true);
    expect(firestoreImporters).toContain('adapters/firestore/entity-store.ts');
    expect(firestoreImporters).toContain('adapters/firestore/graph-store.ts');
    expect(firestoreImporters).toContain('adapters/firestore/prediction-store.ts');
  });
});
