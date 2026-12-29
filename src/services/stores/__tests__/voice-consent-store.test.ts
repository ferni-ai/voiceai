/**
 * The voice consent store on Firestore: nothing lands under an account that is erased or
 * being erased, a try is claimed and counted, and one account's consent is out of reach
 * from another. A small in-memory Firestore stands in for the real one.
 */
import type { Firestore } from '@google-cloud/firestore';
import { describe, expect, it } from 'vitest';
import type { VoiceConsentRecord } from '../../custom-agent/domain/voice-consent-record.js';
import { firestoreVoiceConsentStore } from '../voice-consent-store.js';

type Doc = Record<string, unknown>;

/** Just the calls the store makes, over a map of document paths. Transaction writes apply at once. */
function memoryFirestore(docs: Map<string, Doc>): Firestore {
  const snap = (path: string) => ({ exists: docs.has(path), data: () => docs.get(path) });
  const update = (path: string, data: Doc): void => {
    const doc = docs.get(path);
    if (!doc) throw new Error(`NOT_FOUND: ${path}`);
    docs.set(path, { ...doc, ...data });
  };
  const ref = (path: string): unknown => ({
    path,
    collection: (name: string) => col(`${path}/${name}`),
    get: async () => snap(path),
    update: async (data: Doc) => update(path, data),
  });
  const col = (path: string) => ({
    doc: (id: string) => ref(`${path}/${id}`),
    where: (field: string, _op: '==', value: unknown) => ({
      get: async () => {
        const hits = [...docs.keys()].filter(
          (key) =>
            key.startsWith(`${path}/`) &&
            !key.slice(path.length + 1).includes('/') &&
            docs.get(key)?.[field] === value
        );
        return {
          docs: hits.map((key) => ({ ref: { path: key }, data: () => docs.get(key) })),
          empty: !hits.length,
          size: hits.length,
        };
      },
    }),
  });
  const db = {
    collection: (name: string) => col(name),
    batch: () => {
      const gone: string[] = [];
      return {
        delete: (r: { path: string }) => void gone.push(r.path),
        commit: async () => gone.forEach((path) => docs.delete(path)),
      };
    },
    runTransaction: async <T>(work: (tx: unknown) => Promise<T>): Promise<T> =>
      work({
        get: async (r: { path: string }) => snap(r.path),
        create: (r: { path: string }, data: Doc) => {
          if (docs.has(r.path)) throw new Error(`ALREADY_EXISTS: ${r.path}`);
          docs.set(r.path, data);
        },
        update: (r: { path: string }, data: Doc) => update(r.path, data),
      }),
  };
  return db as unknown as Firestore;
}

const RECORD: VoiceConsentRecord = {
  agentId: 'agent-1',
  forWhom: 'self',
  status: 'pending',
  statement: {
    text: 'My name is Dana Reyes.',
    checkWords: ['apple', 'bridge', 'candle'],
    spokenDate: 'December 12, 2026',
    subjectName: 'Dana Reyes',
    creatorName: null,
  },
  creatorUid: 'uid-1',
  createdAt: 0,
  expiresAt: 1000,
  attempts: 0,
};
const CONSENT = 'bogle_users/uid-1/voice_consents/consent-1';

function setup(account: Doc | null = { name: 'x' }) {
  const docs = new Map<string, Doc>();
  if (account) docs.set('bogle_users/uid-1', account);
  return { docs, store: firestoreVoiceConsentStore(memoryFirestore(docs)) };
}

describe('firestoreVoiceConsentStore', () => {
  it('keeps a consent under the account it was started from', async () => {
    const { docs, store } = setup();
    await store.create('uid-1', 'consent-1', RECORD);
    expect(docs.get(CONSENT)).toEqual(RECORD);
  });

  it('writes nothing under an account that is being erased, or already gone', async () => {
    for (const account of [{ erasing: true }, null]) {
      const { docs, store } = setup(account);
      await expect(store.create('uid-1', 'consent-1', RECORD)).rejects.toThrow(/erased/);
      expect(docs.has(CONSENT)).toBe(false);
    }
  });

  it('marks nothing verified once the account is being erased', async () => {
    const { docs, store } = setup();
    await store.create('uid-1', 'consent-1', RECORD);
    docs.set('bogle_users/uid-1', { erasing: true });
    await expect(store.markVerified('uid-1', 'consent-1', 5, 'heard')).rejects.toThrow(/erased/);
    expect(docs.get(CONSENT)?.status).toBe('pending');
  });

  it('marks a consent verified with what was heard', async () => {
    const { docs, store } = setup();
    await store.create('uid-1', 'consent-1', RECORD);
    await store.markVerified('uid-1', 'consent-1', 5, 'heard');
    expect(docs.get(CONSENT)).toMatchObject({
      status: 'verified',
      verifiedAt: 5,
      transcript: 'heard',
    });
  });

  it('counts each claimed try in the stored record', async () => {
    const { docs, store } = setup();
    await store.create('uid-1', 'consent-1', RECORD);
    expect(await store.claimAttempt('uid-1', 'consent-1', 'agent-1', 10, 5)).toMatchObject({
      ok: true,
    });
    expect(await store.claimAttempt('uid-1', 'consent-1', 'agent-1', 10, 5)).toMatchObject({
      ok: true,
    });
    expect(docs.get(CONSENT)?.attempts).toBe(2);
  });

  it("can't reach another account's consent", async () => {
    const { docs, store } = setup();
    await store.create('uid-1', 'consent-1', RECORD);
    expect(await store.claimAttempt('uid-2', 'consent-1', 'agent-1', 10, 5)).toEqual({
      ok: false,
      reason: 'not_found',
    });
    expect(docs.get(CONSENT)?.attempts).toBe(0);
    docs.set('bogle_users/uid-2', { name: 'y' });
    await expect(store.markVerified('uid-2', 'consent-1', 5, 'heard')).rejects.toThrow(/NOT_FOUND/);
    expect(docs.get(CONSENT)?.status).toBe('pending');
  });

  describe('cloning under a consent', () => {
    const VERIFIED_AT = 1_000;
    const NOW = VERIFIED_AT + 60_000;
    async function passed(store: ReturnType<typeof setup>['store']) {
      await store.create('uid-1', 'consent-1', RECORD);
      await store.markVerified('uid-1', 'consent-1', VERIFIED_AT, 'heard');
    }

    it('lets samples be recorded only under a passed consent for this agent', async () => {
      const { store } = setup();
      await store.create('uid-1', 'consent-1', RECORD);
      expect(await store.sampleRefusal('uid-1', 'consent-1', 'agent-1', NOW)).toBe('not_verified');
      await store.markVerified('uid-1', 'consent-1', VERIFIED_AT, 'heard');
      expect(await store.sampleRefusal('uid-1', 'consent-1', 'agent-1', NOW)).toBeNull();
      expect(await store.sampleRefusal('uid-1', 'consent-1', 'agent-2', NOW)).toBe('no_consent');
      expect(await store.sampleRefusal('uid-2', 'consent-1', 'agent-1', NOW)).toBe('no_consent');
    });

    it("keeps the reader's print and matches samples against it", async () => {
      const { docs, store } = setup();
      const reader = { vector: [1, 0, 0], method: 'neural' as const };
      await store.create('uid-1', 'consent-1', RECORD);
      await store.markVerified('uid-1', 'consent-1', VERIFIED_AT, 'heard', reader);
      expect(docs.get('bogle_users/uid-1/voice_consents/consent-1')?.speakerPrint).toEqual(reader);
      const same = { vector: [0.9, 0.43589, 0], method: 'neural' as const };
      const other = { vector: [0, 1, 0], method: 'neural' as const };
      expect(await store.sampleRefusal('uid-1', 'consent-1', 'agent-1', NOW, [same])).toBeNull();
      expect(await store.sampleRefusal('uid-1', 'consent-1', 'agent-1', NOW, [other])).toBe(
        'speaker_mismatch'
      );
      expect(await store.sampleRefusal('uid-1', 'consent-1', 'agent-1', NOW, null)).toBe(
        'speaker_check_unavailable'
      );
    });

    it('records the samples, then spends the consent once on exactly those', async () => {
      const { docs, store } = setup();
      await passed(store);
      const reader = { vector: [1, 0, 0], method: 'neural' as const };
      await store.markVerified('uid-1', 'consent-1', VERIFIED_AT, 'heard', reader);
      await store.attachUpload('uid-1', 'consent-1', 'upload-1');
      expect(await store.spendOnClone('uid-1', 'consent-1', 'agent-1', 'upload-2', NOW)).toBe(
        'wrong_sample'
      );
      expect(docs.get(CONSENT)?.usedAt).toBeUndefined();
      expect(docs.get(CONSENT)?.speakerPrint).toEqual(reader);
      expect(await store.spendOnClone('uid-1', 'consent-1', 'agent-1', 'upload-1', NOW)).toBeNull();
      expect(docs.get(CONSENT)?.usedAt).toBe(NOW);
      // Spending keeps the print (a failed clone gives the consent back); the clone drops it
      expect(docs.get(CONSENT)?.speakerPrint).toEqual(reader);
      await store.forgetReaderPrint('uid-1', 'consent-1');
      expect(docs.get(CONSENT)?.speakerPrint).toBeNull();
      expect(await store.spendOnClone('uid-1', 'consent-1', 'agent-1', 'upload-1', NOW)).toBe(
        'consent_used'
      );
    });

    it('gives a spent consent back for another try', async () => {
      const { store } = setup();
      await passed(store);
      await store.attachUpload('uid-1', 'consent-1', 'upload-1');
      await store.spendOnClone('uid-1', 'consent-1', 'agent-1', 'upload-1', NOW);
      await store.releaseClone('uid-1', 'consent-1');
      expect(await store.spendOnClone('uid-1', 'consent-1', 'agent-1', 'upload-1', NOW)).toBeNull();
    });

    it('records, spends and releases nothing once the account is being erased', async () => {
      const { docs, store } = setup();
      await passed(store);
      await store.attachUpload('uid-1', 'consent-1', 'upload-1');
      docs.set('bogle_users/uid-1', { erasing: true });
      await expect(store.attachUpload('uid-1', 'consent-1', 'upload-9')).rejects.toThrow(/erased/);
      await expect(
        store.spendOnClone('uid-1', 'consent-1', 'agent-1', 'upload-1', NOW)
      ).rejects.toThrow(/erased/);
      expect(docs.get(CONSENT)).toMatchObject({ uploadId: 'upload-1' });
      expect(docs.get(CONSENT)?.usedAt).toBeUndefined();
    });

    it('gives nothing back once the account is being erased', async () => {
      const { docs, store } = setup();
      await passed(store);
      await store.attachUpload('uid-1', 'consent-1', 'upload-1');
      await store.spendOnClone('uid-1', 'consent-1', 'agent-1', 'upload-1', NOW);
      docs.set('bogle_users/uid-1', { erasing: true });
      await expect(store.releaseClone('uid-1', 'consent-1')).rejects.toThrow(/erased/);
      expect(docs.get(CONSENT)?.usedAt).toBe(NOW);
    });
  });

  it("erases a deleted agent's consents and leaves other agents' alone", async () => {
    const { docs, store } = setup();
    await store.create('uid-1', 'consent-1', RECORD);
    await store.create('uid-1', 'consent-2', RECORD);
    await store.create('uid-1', 'consent-3', { ...RECORD, agentId: 'agent-2' });
    expect(await store.eraseForAgent('uid-1', 'agent-1')).toBe(2);
    expect(docs.has(CONSENT)).toBe(false);
    expect(docs.has('bogle_users/uid-1/voice_consents/consent-2')).toBe(false);
    expect(docs.has('bogle_users/uid-1/voice_consents/consent-3')).toBe(true);
    expect(await store.eraseForAgent('uid-1', 'agent-1')).toBe(0);
  });

  it("keeps a voiceprint consent naming the agent: it is the person's own, not the agent's", async () => {
    const { docs, store } = setup();
    const voiceprint = { ...RECORD, statement: { ...RECORD.statement, purpose: 'voiceprint' } };
    await store.create('uid-1', 'consent-1', voiceprint as typeof RECORD);
    await store.create('uid-1', 'consent-2', RECORD);
    expect(await store.eraseForAgent('uid-1', 'agent-1')).toBe(1);
    expect(docs.has(CONSENT)).toBe(true);
    expect(docs.has('bogle_users/uid-1/voice_consents/consent-2')).toBe(false);
  });
});
