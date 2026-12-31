/**
 * copy-user.ts against the Firestore emulator, two databases side by side: a dry
 * run writes nothing, only the given uid's allowlisted documents reach ferni-dev, with
 * their Timestamps, and everything else (memories included) stays behind.
 * Skips unless FIRESTORE_EMULATOR_HOST is set:
 *
 *   firebase emulators:exec --only firestore:ferni-dev --project demo-devdb \
 *     "pnpm vitest run -c vitest.config.unit.ts scripts/devdb/__tests__/copy-user.emulator.test.ts"
 */
import { FieldValue, Firestore, Timestamp } from '@google-cloud/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { copyUser } from '../copy-user.js';

// The secret filter (export-redaction.ts) checks values against the real Firestore classes;
// the shared unit setup fakes that module
vi.mock('firebase-admin/firestore', async () => vi.importActual('firebase-admin/firestore'));

const ME = 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1w';
const OTHER = 'Zy9xWv8uTs7rQp6oNm5lKj4iHg3f';
const AT = Timestamp.fromDate(new Date('2026-10-01T12:00:00Z'));

describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('copy-user on the emulator', () => {
  let source: Firestore;
  let dest: Firestore;

  /** Every document path in a database. */
  const paths = async (db: Firestore): Promise<string[]> => {
    const out: string[] = [];
    const walk = async (cols: FirebaseFirestore.CollectionReference[]): Promise<void> => {
      for (const col of cols) {
        for (const ref of await col.listDocuments()) {
          if ((await ref.get()).exists) out.push(ref.path);
          await walk(await ref.listCollections());
        }
      }
    };
    await walk(await db.listCollections());
    return out.sort();
  };

  beforeEach(async () => {
    // A project per test: nothing carries over between runs or tests
    const projectId = `demo-devdb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    source = new Firestore({ projectId, databaseId: '(default)' });
    dest = new Firestore({ projectId, databaseId: 'ferni-dev' });
    const seed: Array<[string, Record<string, unknown>]> = [
      [`bogle_users/${ME}`, { name: 'me', createdAt: AT, linkedInTokens: { access_token: 'x' } }],
      // secrets inside a copied document: dropped, the Timestamps beside them kept
      [
        `bogle_users/${ME}/routing_preferences/bandit`,
        {
          preferredTools: ['weather'],
          at: AT,
          fcmTokens: ['f'],
          device: { pushToken: 'p', seenAt: AT },
        },
      ],
      [
        `feature_flag_overrides/${ME}`,
        { flags: { SOME_FLAG: 'on', ODD: { note: 'x' } }, setBy: 'pat@example.invalid' },
      ],
      // the person's memories: not on the allowlist, they stay in prod
      [`bogle_users/${ME}/memories/m1`, { text: 'a made-up memory', at: AT }],
      [`bogle_users/${ME}/memories/m1/notes/n1`, { deep: true }],
      // excluded names below depth 1, and under an owner-field doc: must stay behind
      [`bogle_users/${ME}/memories/m1/contacts/c`, { phone: '+15550000004' }],
      [`bogle_users/${ME}/memories/m1/push_subscriptions/p`, { endpoint: 'https://push.invalid' }],
      ['entities/mine1/contacts/c', { phone: '+15550000005' }],
      ['entities/mine1/push_subscriptions/p', { endpoint: 'https://push.invalid' }],
      // owner field nested in a map: { injection: { userId } }, not a literal dotted key
      ['context_injection_outcomes/mine', { injection: { userId: ME }, at: AT }],
      ['context_injection_outcomes/theirs', { injection: { userId: OTHER } }],
      [`bogle_users/${ME}/contacts/c1`, { phone: '+15550000001' }],
      [`bogle_users/${ME}/meeting_interactions/i1`, { personEmail: 'someone@example.invalid' }],
      [`bogle_users/${ME}/deferred_calls/d1`, { to: '+15550000002' }],
      [`bogle_users/${ME}/reminders/r1`, { dueAt: AT }],
      [`bogle_users/${ME}/outreach_attempts/o1`, { at: AT }],
      [`bogle_users/${ME}/ferni_commitments/f1`, { dueBy: 'tomorrow' }],
      [`outreach_profiles/${ME}`, { cadence: 'weekly' }],
      // credentials and an unreviewed store under the user records: never copied
      [`bogle_users/${ME}/smart_home/hue`, { bridgeKey: 'k' }],
      [`bogle_users/${ME}/plaid_tokens/data`, { encrypted: 'e' }],
      [`bogle_users/${ME}/a_store_nobody_reviewed/x`, { v: 1 }],
      [`users/${ME}/calendar_providers/outlook`, { refreshToken: 'r' }],
      [`users/${ME}/notes/j1`, { note: 'mine' }],
      [`entity_store/${ME}/entities/e1`, { name: 'mine' }],
      ['entities/mine1', { userId: ME, at: AT }],
      ['entities/theirs1', { userId: OTHER }],
      ['phone_mappings/+15550000003', { userId: ME }],
      [`bogle_users/${OTHER}`, { name: 'other' }],
      [`bogle_users/${OTHER}/memories/m1`, { text: 'theirs' }],
      [`users/${OTHER}/notes/j1`, { note: 'theirs' }],
    ];
    for (const [path, data] of seed) await source.doc(path).set(data);
  });

  it('a dry run counts but writes nothing', async () => {
    const counts = await copyUser({ source, dest, uids: [ME], apply: false });
    expect(counts['bogle_users/{uid}']).toEqual({ found: 2, copied: 2, skipped: 0 });
    expect(await paths(dest)).toEqual([]);
  });

  it('copies only the allowlist for this uid, with Timestamps, and nothing else', async () => {
    await copyUser({ source, dest, uids: [ME], apply: true });
    expect(await paths(dest)).toEqual(
      [
        `bogle_users/${ME}`,
        `bogle_users/${ME}/routing_preferences/bandit`,
        `feature_flag_overrides/${ME}`,
      ].sort()
    );
    const profile = (await dest.doc(`bogle_users/${ME}`).get()).data();
    expect(profile).not.toHaveProperty('name');
    expect(profile).not.toHaveProperty('linkedInTokens');
    expect((profile?.createdAt as Timestamp).isEqual(AT)).toBe(true);
    const override = (await dest.doc(`feature_flag_overrides/${ME}`).get()).data();
    expect(override).toEqual({ flags: { SOME_FLAG: 'on' } });
    const memory = await dest.doc(`bogle_users/${ME}/routing_preferences/bandit`).get();
    const copied = memory.get('at');
    expect(copied).toBeInstanceOf(Timestamp);
    expect((copied as Timestamp).isEqual(AT)).toBe(true);
    expect(memory.get('fcmTokens')).toBeUndefined();
    expect(memory.get('device.pushToken')).toBeUndefined();
    expect((memory.get('device.seenAt') as Timestamp).isEqual(AT)).toBe(true);
    // the source is untouched
    expect(await paths(source)).toHaveLength(30);
  });

  it("copies no semantic index entry: the person's own words stay in prod too", async () => {
    const embedding = FieldValue.vector([0.1, 0.2, 0.3]);
    const index: Array<[string, Record<string, unknown>]> = [
      ['vectors/trust_inside_joke_mine', { text: 'mine', embedding, metadata: { userId: ME } }],
      ['vectors/theirs', { text: 'theirs', embedding, metadata: { userId: OTHER } }],
      ['vectors/spaced', { text: 'decoy', metadata: { userId: ` ${ME}` } }],
      ['vectors/top-level', { text: 'decoy', userId: ME, metadata: {} }],
      ['vectors/persona_chunk_0', { text: 'persona knowledge', metadata: { source: 'persona' } }],
      // a meeting's index entry carries the attendees' emails: it stays in prod
      [
        'vectors/meeting',
        {
          text: 'mine',
          metadata: { userId: ME, entityType: 'meeting_memory', attendees: ['a@x.invalid'] },
        },
      ],
      [`memory_vectors/${ME}:m1`, { text: 'mine', embedding, metadata: { userId: ME } }],
      [`memory_vectors/${OTHER}:m1`, { text: 'theirs', metadata: { userId: OTHER } }],
    ];
    for (const [path, data] of index) await source.doc(path).set(data);

    const counts = await copyUser({ source, dest, uids: [ME], apply: true });

    expect(counts['vectors[metadata.userId]']).toBeUndefined();
    expect(counts['memory_vectors[metadata.userId]']).toBeUndefined();
    expect((await paths(dest)).filter((p) => /^(memory_)?vectors\//.test(p))).toEqual([]);
    // the copy ran: the account record came along
    expect(counts['bogle_users/{uid}']?.copied).toBe(2);
  });

  it('skips what dev already has unless --overwrite', async () => {
    const state = `bogle_users/${ME}/routing_preferences/bandit`;
    await dest.doc(state).set({ preferredTools: ['dev edit'] });
    const first = await copyUser({ source, dest, uids: [ME], apply: true });
    expect(first['bogle_users/{uid}']?.skipped).toBe(1);
    expect((await dest.doc(state).get()).get('preferredTools')).toEqual(['dev edit']);
    await copyUser({ source, dest, uids: [ME], apply: true, overwrite: true });
    expect((await dest.doc(state).get()).get('preferredTools')).toEqual(['weather']);
  });
});
