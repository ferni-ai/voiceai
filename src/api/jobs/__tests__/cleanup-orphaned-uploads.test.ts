import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Storage } from '@google-cloud/storage';
import type { Firestore } from 'firebase-admin/firestore';

const mockGetAdminFirestore = vi.fn();
const mockStorageBucket = vi.fn();

vi.mock('../../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: () => mockGetAdminFirestore(),
}));

vi.mock('@google-cloud/storage', () => ({
  Storage: vi.fn().mockImplementation(function MockStorage() {
    return {
      bucket: mockStorageBucket,
    };
  }),
}));

const { cleanupOrphanedUploads, handleCleanupOrphanedUploads } =
  await import('../cleanup-orphaned-uploads.js');

const NOW_MS = Date.parse('2026-12-10T12:00:00.000Z');
const OLD_TIME = new Date(NOW_MS - 36 * 60 * 60 * 1000).toISOString(); // 36h ago (> 24h)
const FRESH_TIME = new Date(NOW_MS - 2 * 60 * 60 * 1000).toISOString(); // 2h ago (< 24h)
const BUCKET_NAME = 'voiceai-custom-agents';

interface FakeGcsFile {
  name: string;
  getMetadata: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
}

function makeGcsFile(name: string, timeCreated: string | undefined = OLD_TIME): FakeGcsFile {
  return {
    name,
    getMetadata: vi.fn(async () => [{ timeCreated }]),
    delete: vi.fn(async () => undefined),
  };
}

function makeFakeStorage(filesByPrefix: Record<string, FakeGcsFile[]>): Storage {
  const bucket = {
    getFiles: vi.fn(async ({ prefix }: { prefix: string }) => [filesByPrefix[prefix] ?? []]),
  };
  return {
    bucket: vi.fn(() => bucket),
  } as unknown as Storage;
}

interface FakeFirestoreOptions {
  /** Seeded documents keyed by `collection/userId/custom_agents/agentId` */
  docs?: Record<string, Record<string, unknown>>;
  /** Custom snapshot or error override keyed by `collection/userId/custom_agents/agentId` */
  overrides?: Record<string, () => Promise<unknown>>;
}

function makeFakeFirestore(options: FakeFirestoreOptions = {}) {
  const docs = options.docs ?? {};
  const overrides = options.overrides ?? {};
  const queriedCollections: string[] = [];
  const queriedPaths: string[] = [];

  const db = {
    collection: vi.fn((collectionName: string) => {
      queriedCollections.push(collectionName);
      return {
        doc: vi.fn((userId: string) => ({
          collection: vi.fn((subcollectionName: string) => ({
            doc: vi.fn((agentId: string) => ({
              get: vi.fn(async () => {
                const path = `${collectionName}/${userId}/${subcollectionName}/${agentId}`;
                queriedPaths.push(path);
                const override = overrides[path];
                if (override) {
                  return override();
                }
                if (Object.prototype.hasOwnProperty.call(docs, path)) {
                  const data = docs[path];
                  return {
                    exists: true,
                    data: () => data,
                  };
                }
                return {
                  exists: false,
                  data: () => undefined,
                };
              }),
            })),
          })),
        })),
      };
    }),
  } as unknown as Firestore;

  return { db, queriedCollections, queriedPaths };
}

describe('cleanup-orphaned-uploads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('bogle_users active voice sample preservation', () => {
    it('preserves active bogle_users custom-agent voice samples >24h old across all supported URL fields', async () => {
      const files = [
        makeGcsFile('voice-samples/u1/a1/sample-audio-sample-url.webm', OLD_TIME),
        makeGcsFile('voice-samples/u1/a2/sample-signed.webm', OLD_TIME),
        makeGcsFile('voice-samples/u2/a3/sample-audio-url.wav', OLD_TIME),
        makeGcsFile('voice-samples/u2/a4/sample-gcs-uri.mp3', OLD_TIME),
        makeGcsFile('voice-samples/u3/a5/sample-voice-sample-url.webm', OLD_TIME),
        makeGcsFile('voice-samples/u3/a6/upload_1700000000_xyz.webm', OLD_TIME),
        makeGcsFile('voice-samples/u4/a7/top-level-sample.wav', OLD_TIME),
      ];

      const { db, queriedCollections } = makeFakeFirestore({
        docs: {
          'bogle_users/u1/custom_agents/a1': {
            status: 'active',
            voice: {
              type: 'cloned',
              audioSampleUrl: `gs://${BUCKET_NAME}/voice-samples/u1/a1/sample-audio-sample-url.webm`,
            },
          },
          'bogle_users/u1/custom_agents/a2': {
            status: 'draft',
            voice: {
              type: 'cloned',
              audioSampleUrl: `https://storage.googleapis.com/${BUCKET_NAME}/voice-samples/u1/a2/sample-signed.webm?X-Goog-Signature=abc123`,
            },
          },
          'bogle_users/u2/custom_agents/a3': {
            voice: {
              audioUrl: `https://storage.googleapis.com/${BUCKET_NAME}/voice-samples/u2/a3/sample-audio-url.wav`,
            },
          },
          'bogle_users/u2/custom_agents/a4': {
            voice: {
              gcsUri: `gs://${BUCKET_NAME}/voice-samples/u2/a4/sample-gcs-uri.mp3`,
            },
          },
          'bogle_users/u3/custom_agents/a5': {
            voice: {
              voiceSampleUrl: 'voice-samples/u3/a5/sample-voice-sample-url.webm',
            },
          },
          'bogle_users/u3/custom_agents/a6': {
            voice: {
              type: 'cloned',
              audioSampleUrl: 'upload://upload_1700000000_xyz',
            },
          },
          'bogle_users/u4/custom_agents/a7': {
            voiceSampleUrl: `gs://${BUCKET_NAME}/voice-samples/u4/a7/top-level-sample.wav`,
          },
        },
      });

      const storage = makeFakeStorage({ 'voice-samples/': files });
      const result = await cleanupOrphanedUploads({
        storage,
        db,
        bucketName: BUCKET_NAME,
        now: () => NOW_MS,
      });

      expect(result).toEqual({
        checked: files.length,
        deleted: 0,
        errors: 0,
        orphanedFiles: [],
      });
      for (const file of files) {
        expect(file.delete).not.toHaveBeenCalled();
      }
      expect(queriedCollections.length).toBeGreaterThan(0);
      expect(queriedCollections.every((name) => name === 'bogle_users')).toBe(true);
    });

    it('preserves recent (<24h) voice samples and directory placeholders without deleting', async () => {
      const freshFile = makeGcsFile('voice-samples/u1/missing-agent/fresh.webm', FRESH_TIME);
      const keepFile = makeGcsFile('voice-samples/.keep', OLD_TIME);
      const { db, queriedPaths } = makeFakeFirestore();
      const storage = makeFakeStorage({ 'voice-samples/': [freshFile, keepFile] });

      const result = await cleanupOrphanedUploads({
        storage,
        db,
        bucketName: BUCKET_NAME,
        now: () => NOW_MS,
      });

      expect(result.checked).toBe(1);
      expect(result.deleted).toBe(0);
      expect(freshFile.delete).not.toHaveBeenCalled();
      expect(keepFile.delete).not.toHaveBeenCalled();
      expect(queriedPaths).toEqual([]);
    });
  });

  describe('orphaned upload deletion', () => {
    it('deletes genuinely orphaned uploads >24h old while preserving active ones', async () => {
      const activeFile = makeGcsFile('voice-samples/u1/a1/active.webm', OLD_TIME);
      const deletedAgentOrphan = makeGcsFile('voice-samples/u1/deleted-agent/old.webm', OLD_TIME);
      const replacedSampleOrphan = makeGcsFile('voice-samples/u1/a1/old-sample.webm', OLD_TIME);
      const partialNameOrphan = makeGcsFile('voice-samples/u1/a1/active.webm.bak', OLD_TIME);
      const legacyUsersOnlyOrphan = makeGcsFile('voice-samples/u2/a2/legacy.webm', OLD_TIME);
      const stockVoiceAgentOrphan = makeGcsFile('voice-samples/u3/a3/abandoned.webm', OLD_TIME);

      const { db } = makeFakeFirestore({
        docs: {
          'bogle_users/u1/custom_agents/a1': {
            voice: {
              type: 'cloned',
              audioSampleUrl: `gs://${BUCKET_NAME}/voice-samples/u1/a1/active.webm`,
            },
          },
          // Seeded ONLY in legacy `users/` collection, not `bogle_users/`
          'users/u2/custom_agents/a2': {
            voice: {
              audioSampleUrl: `gs://${BUCKET_NAME}/voice-samples/u2/a2/legacy.webm`,
            },
          },
          // Agent exists in `bogle_users/` but switched to a premade stock voice
          'bogle_users/u3/custom_agents/a3': {
            voice: {
              type: 'selected',
              voiceId: 'stock-calm',
              status: 'ready',
            },
          },
        },
      });

      const storage = makeFakeStorage({
        'voice-samples/': [
          activeFile,
          deletedAgentOrphan,
          replacedSampleOrphan,
          partialNameOrphan,
          legacyUsersOnlyOrphan,
          stockVoiceAgentOrphan,
        ],
      });

      const result = await cleanupOrphanedUploads({
        storage,
        db,
        bucketName: BUCKET_NAME,
        now: () => NOW_MS,
      });

      expect(activeFile.delete).not.toHaveBeenCalled();
      expect(deletedAgentOrphan.delete).toHaveBeenCalledTimes(1);
      expect(replacedSampleOrphan.delete).toHaveBeenCalledTimes(1);
      expect(partialNameOrphan.delete).toHaveBeenCalledTimes(1);
      expect(legacyUsersOnlyOrphan.delete).toHaveBeenCalledTimes(1);
      expect(stockVoiceAgentOrphan.delete).toHaveBeenCalledTimes(1);

      expect(result.checked).toBe(6);
      expect(result.deleted).toBe(5);
      expect(result.errors).toBe(0);
      expect(result.orphanedFiles).toEqual([
        'voice-samples/u1/deleted-agent/old.webm',
        'voice-samples/u1/a1/old-sample.webm',
        'voice-samples/u1/a1/active.webm.bak',
        'voice-samples/u2/a2/legacy.webm',
        'voice-samples/u3/a3/abandoned.webm',
      ]);
    });

    it('does not treat partial filename suffix as a match', async () => {
      const partialSuffixOrphan = makeGcsFile('voice-samples/u1/a1/sample.webm', OLD_TIME);
      const referencedFile = makeGcsFile('voice-samples/u1/a1/my-sample.webm', OLD_TIME);
      const { db } = makeFakeFirestore({
        docs: {
          'bogle_users/u1/custom_agents/a1': {
            voice: {
              audioSampleUrl: `gs://${BUCKET_NAME}/voice-samples/u1/a1/my-sample.webm`,
            },
          },
        },
      });

      const result = await cleanupOrphanedUploads({
        storage: makeFakeStorage({ 'voice-samples/': [partialSuffixOrphan, referencedFile] }),
        db,
        bucketName: BUCKET_NAME,
        now: () => NOW_MS,
      });

      expect(partialSuffixOrphan.delete).toHaveBeenCalledTimes(1);
      expect(referencedFile.delete).not.toHaveBeenCalled();
      expect(result).toEqual({
        checked: 2,
        deleted: 1,
        errors: 0,
        orphanedFiles: ['voice-samples/u1/a1/sample.webm'],
      });
    });
  });

  describe('fail-closed protection on reference query errors', () => {
    it('aborts deletion and deletes ZERO GCS objects when querying active references throws', async () => {
      const orphanFile = makeGcsFile('voice-samples/u1/deleted-agent/orphan.webm', OLD_TIME);
      const failingQueryFile = makeGcsFile('voice-samples/u2/a2/active.webm', OLD_TIME);
      const expiredTempFile = makeGcsFile('temp/stale.webm', OLD_TIME);

      const { db } = makeFakeFirestore({
        overrides: {
          'bogle_users/u2/custom_agents/a2': async () => {
            throw new Error('Firestore UNAVAILABLE');
          },
        },
      });

      const storage = makeFakeStorage({
        'voice-samples/': [orphanFile, failingQueryFile],
        'temp/': [expiredTempFile],
      });

      await expect(
        cleanupOrphanedUploads({
          storage,
          db,
          bucketName: BUCKET_NAME,
          now: () => NOW_MS,
        })
      ).rejects.toThrow('Firestore UNAVAILABLE');

      expect(orphanFile.delete).not.toHaveBeenCalled();
      expect(failingQueryFile.delete).not.toHaveBeenCalled();
      expect(expiredTempFile.delete).not.toHaveBeenCalled();
    });

    it('aborts deletion when Firestore returns a malformed snapshot or non-object payload', async () => {
      const malformedSnapshotFile = makeGcsFile('voice-samples/u1/a1/sample.webm', OLD_TIME);
      const { db: malformedDb } = makeFakeFirestore({
        overrides: {
          'bogle_users/u1/custom_agents/a1': async () => null,
        },
      });

      await expect(
        cleanupOrphanedUploads({
          storage: makeFakeStorage({ 'voice-samples/': [malformedSnapshotFile] }),
          db: malformedDb,
          bucketName: BUCKET_NAME,
          now: () => NOW_MS,
        })
      ).rejects.toThrow(/Unexpected Firestore snapshot/);
      expect(malformedSnapshotFile.delete).not.toHaveBeenCalled();

      const badPayloadFile = makeGcsFile('voice-samples/u1/a2/sample.webm', OLD_TIME);
      const { db: badPayloadDb } = makeFakeFirestore({
        overrides: {
          'bogle_users/u1/custom_agents/a2': async () => ({
            exists: true,
            data: () => undefined,
          }),
        },
      });

      await expect(
        cleanupOrphanedUploads({
          storage: makeFakeStorage({ 'voice-samples/': [badPayloadFile] }),
          db: badPayloadDb,
          bucketName: BUCKET_NAME,
          now: () => NOW_MS,
        })
      ).rejects.toThrow(/Unexpected Firestore document payload/);
      expect(badPayloadFile.delete).not.toHaveBeenCalled();
    });

    it('returns HTTP 500 from handleCleanupOrphanedUploads when Firestore lookup fails and uses getAdminFirestore singleton', async () => {
      const voiceFile = makeGcsFile('voice-samples/u1/a1/sample.webm', OLD_TIME);
      const { db } = makeFakeFirestore({
        overrides: {
          'bogle_users/u1/custom_agents/a1': async () => {
            throw new Error('PERMISSION_DENIED');
          },
        },
      });

      mockGetAdminFirestore.mockReturnValue(db);
      mockStorageBucket.mockReturnValue({
        getFiles: vi.fn(async ({ prefix }: { prefix: string }) => [
          prefix === 'voice-samples/' ? [voiceFile] : [],
        ]),
      });

      const res = {
        writeHead: vi.fn(),
        end: vi.fn(),
      };

      await handleCleanupOrphanedUploads(res);

      expect(mockGetAdminFirestore).toHaveBeenCalledTimes(1);
      expect(voiceFile.delete).not.toHaveBeenCalled();
      expect(res.writeHead).toHaveBeenCalledWith(500, { 'Content-Type': 'application/json' });
      expect(JSON.parse(String(res.end.mock.calls[0]?.[0]))).toEqual({
        success: false,
        error: 'Cleanup job failed',
      });
    });
  });
});
