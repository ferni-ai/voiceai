/**
 * copy-user.ts guards, without Firestore I/O: which uids and which databases it
 * refuses, and the reviewed list of what it copies. The copy itself is proven
 * against the emulator in copy-user.emulator.test.ts.
 */
import type { Firestore } from '@google-cloud/firestore';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

import {
  EXPORTED_STORES,
  WITHHELD_STORES,
} from '../../../src/services/platform/user-records-export.js';
import { ERASED_STORES, storeLabel } from '../../../src/services/platform/user-stores.js';
import { PROFILE_TOKEN_FIELDS } from '../../../src/utils/token-at-rest.js';
import {
  assertDatabases,
  COPIED_STORES,
  COPIED_SUBCOLLECTIONS,
  copiedSubcollection,
  copyUser,
  EXCLUDED_STORES,
  EXCLUDED_SUBCOLLECTIONS,
  excludedSubcollection,
  uidRefusal,
} from '../copy-user.js';
import { userRecordSubcollections } from './user-record-writers.js';
import {
  ACCOUNT_FIELDS,
  COPIED_ROOT_STORES,
  COPIED_SUBCOLLECTION_REASONS,
} from '../dev-copy-allowlist.js';

// The secret filter (export-redaction.ts) checks values against the real Firestore classes;
// the shared unit setup fakes that module
vi.mock('firebase-admin/firestore', async () => vi.importActual('firebase-admin/firestore'));

const REAL = 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1w'; // the shape of a Firebase uid, nobody's
// Only databaseId is read before refusing; the unit setup mocks the real client
const db = (databaseId: string) => ({ databaseId }) as unknown as Firestore;

describe('uidRefusal', () => {
  it('takes exactly one real-looking uid', () => {
    expect(uidRefusal([REAL])).toBeNull();
    expect(uidRefusal([])).toMatch(/exactly one/);
    expect(uidRefusal([REAL, REAL])).toMatch(/exactly one/);
  });

  it.each([
    'voice-eval-story-20261021-ab12',
    'e2e-user-1',
    'test-user-dev',
    'AbcTestUserAbcdefghijklmnop',
    'device:cli-1729',
    'anon:abc',
    'phone:+15551234567',
    'anonymous',
    '',
  ])('refuses %j', (uid) => {
    expect(uidRefusal([uid])).not.toBeNull();
  });
});

describe('assertDatabases', () => {
  it('passes only (default) -> ferni-dev', () => {
    expect(() => assertDatabases(db('(default)'), db('ferni-dev'))).not.toThrow();
  });

  it.each([
    ['(default)', '(default)'],
    ['ferni-dev', 'ferni-dev'],
    ['ferni-dev', '(default)'],
    ['(default)', 'ferni-db'],
  ])('refuses %s -> %s', (from, to) => {
    expect(() => assertDatabases(db(from), db(to))).toThrow(/refusing/);
  });

  it('copyUser refuses a wrong destination before reading anything', async () => {
    await expect(
      copyUser({ source: db('(default)'), dest: db('(default)'), uids: [REAL], apply: true })
    ).rejects.toThrow(/refusing/);
  });
});

describe('what is copied', () => {
  const labels = ERASED_STORES.map(storeLabel);

  it('every exclusion names a store in the erasure catalog (no typos)', () => {
    for (const label of Object.keys(EXCLUDED_STORES)) expect(labels).toContain(label);
  });

  it('copies none of the excluded stores, phone_mappings first among them', () => {
    const copied = COPIED_STORES.map(storeLabel);
    expect(copied).not.toContain('phone_mappings[userId]');
    expect(copied).not.toContain('consent[grants.{uid}]'); // a contact's record, not the person's
    for (const label of Object.keys(EXCLUDED_STORES)) expect(copied).not.toContain(label);
  });

  it('every allowlisted root store is in the erasure catalog and none is excluded (no typos)', () => {
    for (const label of Object.keys(COPIED_ROOT_STORES)) {
      expect(labels, label).toContain(label);
      expect(Object.hasOwn(EXCLUDED_STORES, label), label).toBe(false);
    }
    expect(COPIED_STORES.map(storeLabel).sort()).toEqual(Object.keys(COPIED_ROOT_STORES).sort());
  });

  it('copies no store that is not on the allowlist, so a new store stays in prod', () => {
    const held = labels.filter((l) => !Object.hasOwn(COPIED_ROOT_STORES, l));
    expect(held.length).toBeGreaterThan(100);
    const copied = COPIED_STORES.map(storeLabel);
    for (const label of held) expect(copied, label).not.toContain(label);
    for (const label of [
      'entity_store/{uid}',
      'knowledge_graph/{uid}',
      'vectors[metadata.userId]',
    ]) {
      expect(copied, label).not.toContain(label);
    }
  });

  it('leaves health, feelings, journal, voice, money and minor holds in prod', () => {
    const copied = COPIED_STORES.map(storeLabel);
    for (const label of [
      'apple_health_data/{uid}',
      'apple_health_status/{uid}',
      'user_sleep_patterns/{uid}',
      'emotional_history/{uid}',
      'emotional_data/{uid}',
      'emotional_patterns/{uid}',
      'ant_patterns/{uid}',
      'ant_entries/{uid}',
      'voice_memories/{uid}',
      'user_listening_baselines/{uid}',
      'voice_conversations[userId]',
      'minor_care_holds/{uid}',
    ]) {
      expect(copied).not.toContain(label);
    }
    for (const name of [
      'health_metrics',
      'health_summaries',
      'ios_health_w7_summaries',
      'biometric_readings',
      'emotional_arcs',
      'recovery_events',
      'vulnerability_tracking',
      'burnout_patterns',
      'energy_readings',
      'human_signals',
      'unspoken_needs',
      'unsaid_topics',
      'weather_history',
      'protective_boundaries',
      'risk_events',
      'energy',
      'ceo_energy',
      'moods',
      'mood_calendar',
      'wellbeing',
      'journal',
      'ceo_journal',
      'voice_memos',
      'voice_biomarkers',
      'vocal_baseline',
      'voice_prosody',
      'financial_data',
      'behavioral_finance',
      'portfolio',
    ]) {
      expect(copiedSubcollection(name, true)).toBe(false);
      expect(copiedSubcollection(name, false)).toBe(false);
    }
    // nor the person's memories: dev memory tests use fictional data
    for (const name of [
      'memories',
      'dynamic_facts',
      'dynamic_entities',
      'conversation_summaries',
    ]) {
      expect(copiedSubcollection(name, true), name).toBe(false);
    }
  });

  it('excludes scheduling, credential, queue and other-people names, but not ferni_commitments', () => {
    for (const name of [
      'reminders',
      'recurring_reminders',
      'outreach_attempts',
      'outreach_x',
      'contacts',
      'push_subscriptions',
      'google_calendar_tokens',
      'outlook_tokens',
      'on_behalf_calls',
      'deferred_calls',
      'voice_profile',
      // collections of EXCLUDED_STORES entries, wherever they appear
      'phone_mappings',
      'oura_tokens',
      'pending_actions',
      'sponsored_identities',
      'family_messages',
    ]) {
      expect(excludedSubcollection(name)).toBe(true);
    }
    for (const name of ['ferni_commitments', 'memories', 'entities', 'conversations']) {
      expect(excludedSubcollection(name)).toBe(false);
    }
    const copied = COPIED_STORES.map(storeLabel);
    expect(copied.filter((l) => l.startsWith('outreach_'))).toEqual([]);
  });

  it('pins the copied list, so a store added to the catalog is reviewed here', () => {
    expect(COPIED_STORES.map(storeLabel)).toMatchInlineSnapshot(`
      [
        "bogle_users/{uid}",
        "users/{uid}",
        "feature_flag_overrides/{uid}",
      ]
    `);
  });
});

/** The credential stores of the 2026-10-30 audit: each held 0 docs then, none may be copied */
const CREDENTIAL_STORES = [
  'smart_home',
  'plaid_tokens',
  'spotify_links',
  'gmail_send_tokens',
  'wearable_whoop_tokens',
  'wearable_oura_tokens',
  'social_tokens',
  'oauth_tokens',
  'calendar_providers',
  'webhooks',
  'siri_tokens',
  'passkeys',
  'google_calendar_tokens',
  'push_subscriptions',
];

describe('subcollections under a user record: an allowlist', () => {
  const repo = fileURLToPath(new URL('../../..', import.meta.url));

  it('every allowlisted name is one the code writes under bogle_users/{uid} or users/{uid}', () => {
    const written = userRecordSubcollections(repo);
    // the reader is not vacuous: it finds memories, a token store and a smart-home store
    for (const name of [
      'memories',
      'plaid_tokens',
      'gmail_send_tokens',
      'smart_home',
      'passkeys',
    ]) {
      expect(written.has(name), name).toBe(true);
    }
    expect(written.size).toBeGreaterThan(300);
    for (const name of COPIED_SUBCOLLECTIONS) expect(written.has(name), name).toBe(true);
    // and every other name the code writes, or prod held at the export review, stays in prod
    const names = new Set([
      ...written.keys(),
      ...(EXPORTED_STORES.bogle_users ?? []),
      ...(EXPORTED_STORES.users ?? []),
      ...Object.keys(WITHHELD_STORES),
    ]);
    const copied = [...names].filter((n) => copiedSubcollection(n, true));
    expect(copied.sort()).toEqual(Object.keys(COPIED_SUBCOLLECTION_REASONS).sort());
  }, 60_000);

  it('never allowlists a credential or an exclusion', () => {
    for (const name of COPIED_SUBCOLLECTIONS) expect(excludedSubcollection(name), name).toBe(false);
    for (const name of CREDENTIAL_STORES) {
      expect(copiedSubcollection(name, true), name).toBe(false);
      expect(copiedSubcollection(name, false), name).toBe(false);
    }
  });

  it('copies an allowlisted name under the account record, and nothing unlisted or elsewhere', () => {
    expect(copiedSubcollection('routing_preferences', true)).toBe(true);
    expect(copiedSubcollection('a_store_nobody_reviewed', true)).toBe(false);
    expect(copiedSubcollection('routing_preferences', false)).toBe(false);
    expect(copiedSubcollection('entities', false)).toBe(false);
  });

  it('copies only the account fields dev needs: no name, phone, email or profile text', () => {
    for (const field of [
      'name',
      'displayName',
      'firstName',
      'email',
      'phone',
      'phoneNumber',
      'bio',
      'preferences',
    ]) {
      expect(ACCOUNT_FIELDS.has(field), field).toBe(false);
    }
  });
});

/** Just enough of Firestore for copyUser, kept in a Map of document paths */
class FakeDb {
  readonly docs = new Map<string, Record<string, unknown>>();
  constructor(readonly databaseId: string) {}
  private children(path: string): string[] {
    const ids = [...this.docs.keys()]
      .filter((p) => p.startsWith(`${path}/`))
      .map((p) => p.slice(path.length + 1).split('/')[0] ?? '');
    return [...new Set(ids)];
  }
  doc(path: string) {
    return {
      path,
      listCollections: async () =>
        this.children(path).map((id) => this.collection(`${path}/${id}`)),
    };
  }
  collection(path: string) {
    return {
      id: path.split('/').pop(),
      doc: (id: string) => this.doc(`${path}/${id}`),
      listDocuments: async () => this.children(path).map((id) => this.doc(`${path}/${id}`)),
      // where(field, '==', value): the direct documents whose (dotted) field holds value
      where: (field: string, _op: string, value: unknown) => ({
        select: () => ({
          get: async () => ({
            docs: this.children(path)
              .map((id) => `${path}/${id}`)
              .filter((p) => {
                let v: unknown = this.docs.get(p);
                for (const key of field.split('.')) v = (v as Record<string, unknown>)?.[key];
                return v === value;
              })
              .map((p) => ({ ref: this.doc(p) })),
          }),
        }),
      }),
    };
  }
  async getAll(...refs: Array<{ path: string }>) {
    return refs.map((ref) => {
      const data = this.docs.get(ref.path);
      return { exists: data !== undefined, data: () => data, ref };
    });
  }
  batch() {
    const sets: Array<[string, Record<string, unknown>]> = [];
    return {
      set: (ref: { path: string }, data: Record<string, unknown>) =>
        void sets.push([ref.path, data]),
      commit: async () => sets.forEach(([path, data]) => this.docs.set(path, data)),
    };
  }
}

describe('copyUser leaves credentials behind (fake Firestore)', () => {
  it('copies the allowlist only: account settings, no memories, credentials or unlisted stores', async () => {
    const source = new FakeDb('(default)');
    const dest = new FakeDb('ferni-dev');
    const seed: Record<string, Record<string, unknown>> = {
      [`bogle_users/${REAL}`]: {
        name: 'me',
        phone: '+15550000009',
        timezone: 'America/Chicago',
        linkedInTokens: { access_token: 'x' },
        biometricTokens: { t: 'y' },
      },
      [`bogle_users/${REAL}/routing_preferences/bandit`]: { preferredTools: ['weather'] },
      [`bogle_users/${REAL}/routing_preferences/bandit/webhooks/w`]: {
        url: 'https://hook.invalid/s',
      },
      [`bogle_users/${REAL}/memories/m1`]: { text: 'a made-up memory' },
      [`bogle_users/${REAL}/smart_home/hue`]: { bridgeKey: 'k' },
      [`bogle_users/${REAL}/plaid_tokens/data`]: { encrypted: 'e' },
      [`bogle_users/${REAL}/a_store_nobody_reviewed/x`]: { v: 1 },
      [`users/${REAL}/notes/n1`]: { note: 'a made-up note' },
      [`users/${REAL}/passkeys/p1`]: { publicKey: 'pk' },
      [`entity_store/${REAL}/entities/e1`]: { name: 'a made-up person' },
      [`feature_flag_overrides/${REAL}`]: {
        flags: { SOME_FLAG: 'on', OTHER_FLAG: 'off', ODD_FLAG: 'Pat Example, 555-0142' },
        setBy: 'pat@example.invalid',
        reason: 'a made-up note about Pat',
      },
    };
    for (const [path, data] of Object.entries(seed)) source.docs.set(path, data);
    const db = (fake: FakeDb) => fake as unknown as Firestore;

    const counts = await copyUser({
      source: db(source),
      dest: db(dest),
      uids: [REAL],
      apply: true,
    });

    expect([...dest.docs.keys()].sort()).toEqual(
      [
        `bogle_users/${REAL}`,
        `bogle_users/${REAL}/routing_preferences/bandit`,
        `feature_flag_overrides/${REAL}`,
      ].sort()
    );
    expect(dest.docs.get(`bogle_users/${REAL}`)).toEqual({ timezone: 'America/Chicago' });
    // a flag override keeps flag names to 'on' or 'off', nothing else
    expect(dest.docs.get(`feature_flag_overrides/${REAL}`)).toEqual({
      flags: { SOME_FLAG: 'on', OTHER_FLAG: 'off' },
    });
    for (const field of PROFILE_TOKEN_FIELDS) {
      expect(source.docs.get(`bogle_users/${REAL}`)).toHaveProperty(field); // the source keeps it
    }
    expect(counts['bogle_users/{uid}']).toEqual({ found: 2, copied: 2, skipped: 0 });
  });
});

/** Seed a fake prod, copy REAL into a fake dev, return dev's documents */
async function copyInto(
  seed: Record<string, Record<string, unknown>>
): Promise<Map<string, Record<string, unknown>>> {
  const source = new FakeDb('(default)');
  const dest = new FakeDb('ferni-dev');
  for (const [path, data] of Object.entries(seed)) source.docs.set(path, data);
  const db = (fake: FakeDb) => fake as unknown as Firestore;
  await copyUser({ source: db(source), dest: db(dest), uids: [REAL], apply: true });
  return dest.docs;
}

/** Subcollections holding other people's emails, phones or words (round-2 review) */
const THIRD_PARTY = [
  'meeting_interactions',
  'meeting_commitments',
  'email_intelligence',
  'calendar_events',
  'event_planning',
  'calendar_conflicts',
  'meeting_outcomes',
  'background_results',
  'custom_agents',
  'conflict_records',
  'ferni_actions',
  'concierge_requests',
  'special_dates',
  'unified_entities',
  'visual_memories',
  'tool_executions',
  'semantic_intelligence',
  'guest_consents',
  // a missed call's retry offer: the callee's number and the call's purpose, signed (#4547)
  'call_retry_offers',
];

describe('other people stay in prod', () => {
  it.each(THIRD_PARTY)('%s is not copied, under either record or any document', async (name) => {
    expect(COPIED_SUBCOLLECTIONS.has(name)).toBe(false);
    expect(excludedSubcollection(name)).toBe(true);
    const docs = await copyInto({
      [`bogle_users/${REAL}`]: { name: 'me' },
      [`bogle_users/${REAL}/${name}/x`]: { personEmail: 'someone@example.invalid' },
      [`users/${REAL}/${name}/x`]: { attendees: ['someone@example.invalid'] },
      [`bogle_users/${REAL}/memories/m1/${name}/x`]: { phone: '+15550000009' },
      ['entities/mine1']: { userId: REAL },
      [`entities/mine1/${name}/x`]: { personName: 'Someone' },
    });
    expect([...docs.keys()].sort()).toEqual([`bogle_users/${REAL}`]);
  });

  it.each([
    'local_calendar_events[userId]',
    'ferni_actions[userId]',
    'concierge_requests[userId]',
    'feature_checkins[userId]',
    'guest_invites[uid]',
  ])('copies no %s store (attendees, people reached, businesses called, guests)', (label) => {
    expect(COPIED_STORES.map(storeLabel)).not.toContain(label);
    expect(Object.keys(EXCLUDED_STORES)).toContain(label);
  });

  it('copies no action_items: they sit under group_sessions, with participants', async () => {
    expect(COPIED_SUBCOLLECTIONS.has('action_items')).toBe(false);
    const docs = await copyInto({
      [`bogle_users/${REAL}/action_items/a1`]: { assignedTo: 'Someone', text: 'their words' },
    });
    expect([...docs.keys()]).toEqual([]);
  });
});

describe('crisis records and teammate notes stay in prod', () => {
  it.each(['crisis_events', 'crisis_signals', 'teammate_notes'])(
    '%s is not copied, under either record or any document',
    async (name) => {
      expect(COPIED_SUBCOLLECTIONS.has(name)).toBe(false);
      expect(excludedSubcollection(name)).toBe(true);
      const docs = await copyInto({
        [`bogle_users/${REAL}`]: { name: 'me' },
        [`bogle_users/${REAL}/routing_preferences/bandit`]: { preferredTools: ['weather'] },
        [`bogle_users/${REAL}/${name}/x`]: { note: 'a made-up entry' },
        [`users/${REAL}/${name}/x`]: { note: 'a made-up entry' },
        [`bogle_users/${REAL}/routing_preferences/bandit/${name}/x`]: { note: 'a made-up entry' },
      });
      // the routing stats are the control: the copy ran, and none of these came along
      expect([...docs.keys()].sort()).toEqual([
        `bogle_users/${REAL}`,
        `bogle_users/${REAL}/routing_preferences/bandit`,
      ]);
    }
  );

  it('copies no crisis_* store or subcollection', async () => {
    const crisis = (name: string) => name.startsWith('crisis_');
    expect(COPIED_STORES.map(storeLabel).filter(crisis)).toEqual([]);
    expect([...COPIED_SUBCOLLECTIONS].filter(crisis)).toEqual([]);
    expect(Object.keys(EXCLUDED_STORES).filter(crisis).sort()).toEqual([
      'crisis_events[userId]',
      'crisis_signals/{uid}',
    ]);
    const docs = await copyInto({
      [`bogle_users/${REAL}`]: { name: 'me' },
      [`crisis_signals/${REAL}`]: { level: 'a made-up level' },
      ['crisis_events/e1']: { userId: REAL, note: 'a made-up entry' },
    });
    // the record is the control: the copy ran, and neither crisis store came along
    expect([...docs.keys()]).toEqual([`bogle_users/${REAL}`]);
  });
});

describe('a store found by an owner field', () => {
  it('is not on the allowlist: its documents and subcollections stay in prod', async () => {
    const docs = await copyInto({
      ['entities/mine1']: { userId: REAL, name: 'mine' },
      ['entities/mine1/mentions/n1']: { text: 'mine' },
      ['entities/mine1/notes/n2']: { text: 'unreviewed' },
      ['entities/mine1/plaid_tokens/data']: { encrypted: 'e' },
      ['entities/mine1/oauth_tokens/google']: { refresh: 'r' },
      ['entities/mine1/passkeys/p1']: { publicKey: 'pk' },
      ['entities/mine1/mentions/n1/api_keys/k']: { value: 'k' },
      ['entities/theirs1']: { userId: 'Zy9xWv8uTs7rQp6oNm5lKj4iHg3f' },
    });
    expect([...docs.keys()]).toEqual([]);
  });
});

describe('copied documents lose their secrets at every depth', () => {
  it('drops token fields, sealed records and secret values from what is copied', async () => {
    const docs = await copyInto({
      [`bogle_users/${REAL}`]: {
        name: 'me',
        fcmTokens: ['f1'],
        fcmToken: 'f',
        timezone: 'America/Chicago',
        settings: { pushToken: 'p', theme: 'dark' },
      },
      [`bogle_users/${REAL}/routing_preferences/bandit`]: {
        preferredTools: ['weather'],
        contextualBoosts: { morning: 0.2 },
        hook: { url: 'https://hook.invalid', secretKey: 's' },
        note: '{"secretKey":"s","text":"hi"}',
        linked: { encrypted: 'ciphertext' },
        header: 'Bearer abc.def',
      },
    });
    expect(docs.get(`bogle_users/${REAL}`)).toEqual({ timezone: 'America/Chicago' });
    expect(docs.get(`bogle_users/${REAL}/routing_preferences/bandit`)).toEqual({
      preferredTools: ['weather'],
      contextualBoosts: { morning: 0.2 },
      hook: { url: 'https://hook.invalid' },
      note: '{"text":"hi"}',
    });
  });

  it("copies none of the person's memories: facts, people, episodes, summaries", async () => {
    const docs = await copyInto({
      [`bogle_users/${REAL}/dynamic_facts/f1`]: { key: 'favorite_color', value: 'blue' },
      [`bogle_users/${REAL}/dynamic_entities/e1`]: { name: 'a made-up person' },
      [`bogle_users/${REAL}/memories/m1`]: { text: 'a made-up memory' },
      [`bogle_users/${REAL}/conversation_summaries/s1`]: { summary: 'a made-up call' },
      [`knowledge_graph/${REAL}/facts/f1`]: { text: 'a made-up fact' },
    });
    expect([...docs.keys()]).toEqual([]);
  });
});

describe('round 3: the search index, check-in texts, tool-call args', () => {
  it("copies no search-index entry, the person's own or a meeting_memory with attendees", async () => {
    const docs = await copyInto({
      ['vectors/mine']: { text: 'mine', metadata: { userId: REAL, entityType: 'memory' } },
      ['vectors/meeting']: {
        text: 'Meeting: sync',
        metadata: { userId: REAL, entityType: 'meeting_memory', attendees: ['a@example.invalid'] },
      },
      ['memory_vectors/meeting']: {
        text: 'Meeting: sync',
        metadata: { userId: REAL, entityType: 'meeting_memory', attendees: ['a@example.invalid'] },
      },
    });
    expect([...docs.keys()]).toEqual([]);
  });

  it('copies no feature check-in text (the recipient phone, the callee quoted)', async () => {
    const docs = await copyInto({
      ['feature_checkins/c1']: { userId: REAL, text: 'they said yes', toLast4: '0009' },
    });
    expect([...docs.keys()]).toEqual([]);
  });

  it('copies no semantic_intelligence/execution_records (raw tool-call args)', async () => {
    const docs = await copyInto({
      [`bogle_users/${REAL}/semantic_intelligence/execution_records`]: {
        records: [{ tool: 'send_text', args: { to: '+15550000009', message: 'hi' } }],
      },
    });
    expect([...docs.keys()]).toEqual([]);
  });

  it('keeps consent-gated life_outcomes in prod', async () => {
    expect(COPIED_SUBCOLLECTIONS.has('life_outcomes')).toBe(false);
    expect(excludedSubcollection('life_outcomes')).toBe(true);
    const docs = await copyInto({
      [`bogle_users/${REAL}`]: { name: 'me' },
      [`bogle_users/${REAL}/life_outcomes/sleep_hrv_30d_2026-12-10`]: {
        domain: 'sleep_hrv',
        horizonDays: 30,
        source: 'oura',
        baselineValue: 50,
        currentValue: 58,
        delta: 8,
        sampleDays: 30,
        recordedAt: '2026-12-10T00:00:00.000Z',
        schemaVersion: 1,
      },
    });
    expect([...docs.keys()]).toEqual([`bogle_users/${REAL}`]);
  });

  it('excludes brief_item_ledger (per-env morning-brief surfacing ledger)', async () => {
    expect(COPIED_SUBCOLLECTIONS.has('brief_item_ledger')).toBe(false);
    expect(Object.hasOwn(EXCLUDED_SUBCOLLECTIONS, 'brief_item_ledger')).toBe(true);
    expect(excludedSubcollection('brief_item_ledger')).toBe(true);
    expect(copiedSubcollection('brief_item_ledger', true)).toBe(false);
    expect(copiedSubcollection('brief_item_ledger', false)).toBe(false);
    const docs = await copyInto({
      [`bogle_users/${REAL}`]: { name: 'me' },
      [`bogle_users/${REAL}/brief_item_ledger/tasks:a1b2c3d4e5f60123456789ab`]: {
        store: 'tasks',
        refHash: 'a1b2c3d4e5f60123456789ab',
        surfacedCount: 2,
        lastSurfacedAt: '2026-12-01T14:00:00.000Z',
        version: '',
      },
    });
    expect([...docs.keys()]).toEqual([`bogle_users/${REAL}`]);
  });
});
