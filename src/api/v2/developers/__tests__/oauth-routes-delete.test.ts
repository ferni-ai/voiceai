/**
 * Unit tests for paginated OAuth provider/token deletion in developer v2 OAuth routes (AD-06).
 *
 * Proves DELETE /api/v2/developers/oauth/providers/:id deletes tokens in fresh
 * WriteBatch chunks of <= 450 operations without reusing committed batches or
 * exceeding Firestore's 500-op WriteBatch limit for 0, 1, 450, 451, 900, and 1,000+ tokens.
 */
import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COLLECTIONS } from '../shared/types.js';

interface StoredProvider {
  publisherId: string;
  name: string;
}

interface StoredToken {
  publisherId: string;
  providerId: string;
}

interface RecordedBatch {
  deletedKeys: Array<{ collection: string; id: string }>;
  committed: boolean;
  commitCount: number;
}

const store = vi.hoisted(() => ({
  providers: new Map<string, StoredProvider>(),
  tokens: new Map<string, StoredToken>(),
  batches: [] as RecordedBatch[],
  queryLimits: [] as number[],
  ignoreQueryLimit: false,
  failOnCommitIndex: -1,
}));

function makeDocRef(collection: string, id: string) {
  return {
    id,
    collectionName: collection,
    get: async () => {
      const map = collection === COLLECTIONS.OAUTH_PROVIDERS ? store.providers : store.tokens;
      const data = map.get(id);
      return {
        id,
        exists: data !== undefined,
        data: () => data,
        ref: makeDocRef(collection, id),
      };
    },
    delete: async () => {
      if (collection === COLLECTIONS.OAUTH_PROVIDERS) {
        store.providers.delete(id);
      } else if (collection === COLLECTIONS.OAUTH_TOKENS) {
        store.tokens.delete(id);
      }
    },
  };
}

function makeFakeFirestore() {
  return {
    collection: (name: string) => ({
      doc: (id: string) => makeDocRef(name, id),
      where: (field: string, op: string, value: unknown) => {
        if (name !== COLLECTIONS.OAUTH_TOKENS || field !== 'providerId' || op !== '==') {
          throw new Error(`Unexpected query: ${name} where ${field} ${op}`);
        }
        const buildQuery = (limitCount?: number) => ({
          limit: (n: number) => {
            store.queryLimits.push(n);
            return buildQuery(n);
          },
          get: async () => {
            const matching = Array.from(store.tokens.entries())
              .filter(([, data]) => data.providerId === value)
              .map(([id, data]) => ({
                id,
                exists: true,
                data: () => data,
                ref: makeDocRef(COLLECTIONS.OAUTH_TOKENS, id),
              }));
            const sliced =
              !store.ignoreQueryLimit && limitCount !== undefined
                ? matching.slice(0, limitCount)
                : matching;
            return {
              empty: sliced.length === 0,
              size: sliced.length,
              docs: sliced,
            };
          },
        });
        return buildQuery();
      },
    }),
    batch: () => {
      const record: RecordedBatch = {
        deletedKeys: [],
        committed: false,
        commitCount: 0,
      };
      store.batches.push(record);
      const batchIndex = store.batches.length - 1;

      const batchObj = {
        delete: (ref: { id: string; collectionName?: string }) => {
          if (record.committed) {
            throw new Error('Cannot modify a WriteBatch that has been committed.');
          }
          record.deletedKeys.push({
            collection: ref.collectionName ?? 'unknown',
            id: ref.id,
          });
          if (record.deletedKeys.length > 500) {
            throw new Error('WriteBatch exceeds Firestore 500-op limit.');
          }
          return batchObj;
        },
        commit: async () => {
          if (record.committed) {
            throw new Error('Cannot commit a WriteBatch that has already been committed.');
          }
          if (store.failOnCommitIndex === batchIndex) {
            throw new Error('Simulated Firestore batch commit error');
          }
          for (const key of record.deletedKeys) {
            if (key.collection === COLLECTIONS.OAUTH_TOKENS) {
              store.tokens.delete(key.id);
            } else if (key.collection === COLLECTIONS.OAUTH_PROVIDERS) {
              store.providers.delete(key.id);
            }
          }
          record.committed = true;
          record.commitCount++;
        },
      };
      return batchObj;
    },
  };
}

vi.mock('../shared/middleware.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../shared/middleware.js')>()),
  requireApiKeyAuth: vi.fn(async () => ({ publisherId: 'pub_1', apiKeyId: 'key_1' })),
}));

vi.mock('../../../v1/developers/shared/developer-auth.js', () => ({
  getFirestore: async () => makeFakeFirestore(),
}));

const { handleOAuthRoutes } = await import('../oauth-routes.js');

const BASE = '/api/v2/developers/oauth';

async function call(method: string, path: string) {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.url = path;
  req.headers = {};

  const sent = { status: 0, body: '' };
  const res = {
    writeHead: vi.fn((status: number) => {
      sent.status = status;
    }),
    setHeader: vi.fn(),
    end: vi.fn((data?: string) => {
      sent.body = data ?? '';
    }),
  } as unknown as ServerResponse;

  const handled = await handleOAuthRoutes(req, res, path);
  return {
    handled,
    status: sent.status,
    body: sent.body ? (JSON.parse(sent.body) as Record<string, unknown>) : {},
  };
}

function seedProviderAndTokens(providerId: string, tokenCount: number, otherTokens = 3): void {
  store.providers.set(providerId, { publisherId: 'pub_1', name: 'GitHub' });
  for (let i = 0; i < tokenCount; i++) {
    store.tokens.set(`tok_${providerId}_${i}`, { publisherId: 'pub_1', providerId });
  }
  for (let i = 0; i < otherTokens; i++) {
    store.tokens.set(`tok_other_${i}`, { publisherId: 'pub_1', providerId: 'oauth_other' });
  }
}

describe('DELETE /api/v2/developers/oauth/providers/:id paginated batch deletion', () => {
  afterEach(() => {
    store.providers.clear();
    store.tokens.clear();
    store.batches = [];
    store.queryLimits = [];
    store.ignoreQueryLimit = false;
    store.failOnCommitIndex = -1;
  });

  it.each([
    { tokenCount: 0, expectedChunks: [] },
    { tokenCount: 1, expectedChunks: [1] },
    { tokenCount: 450, expectedChunks: [450] },
    { tokenCount: 451, expectedChunks: [450, 1] },
    { tokenCount: 900, expectedChunks: [450, 450] },
    { tokenCount: 1005, expectedChunks: [450, 450, 105] },
  ])(
    'deletes provider with $tokenCount tokens in fresh batches $expectedChunks (<= 450 ops each)',
    async ({ tokenCount, expectedChunks }) => {
      seedProviderAndTokens('oauth_prov_1', tokenCount, 3);

      const res = await call('DELETE', `${BASE}/providers/oauth_prov_1`);

      expect(res.handled).toBe(true);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ success: true, data: { deleted: true } });

      // Provider and all its tokens are gone; unrelated provider tokens remain untouched
      expect(store.providers.has('oauth_prov_1')).toBe(false);
      const remainingForProvider = Array.from(store.tokens.values()).filter(
        (t) => t.providerId === 'oauth_prov_1'
      );
      expect(remainingForProvider).toHaveLength(0);
      expect(store.tokens.size).toBe(3);

      // Every query requested <= 450 rows
      for (const lim of store.queryLimits) {
        expect(lim).toBeLessThanOrEqual(450);
      }

      // Exact batch counts, zero batch reuse, every batch <= 450 ops
      expect(store.batches).toHaveLength(expectedChunks.length);
      expect(store.batches.map((b) => b.deletedKeys.length)).toEqual(expectedChunks);
      for (const batch of store.batches) {
        expect(batch.committed).toBe(true);
        expect(batch.commitCount).toBe(1);
        expect(batch.deletedKeys.length).toBeGreaterThan(0);
        expect(batch.deletedKeys.length).toBeLessThanOrEqual(450);
      }
    }
  );

  it('chunks defensively into <= 450 ops even if a snapshot returns > 450 docs', async () => {
    seedProviderAndTokens('oauth_prov_big', 1001, 2);
    store.ignoreQueryLimit = true;

    const res = await call('DELETE', `${BASE}/providers/oauth_prov_big`);

    expect(res.status).toBe(200);
    expect(store.providers.has('oauth_prov_big')).toBe(false);
    expect(store.tokens.size).toBe(2);
    expect(store.batches.map((b) => b.deletedKeys.length)).toEqual([450, 450, 101]);
    for (const batch of store.batches) {
      expect(batch.committed).toBe(true);
      expect(batch.commitCount).toBe(1);
    }
  });

  it('preserves provider document if a token batch commit fails so retries can finish cleanup', async () => {
    seedProviderAndTokens('oauth_prov_fail', 600, 1);
    store.failOnCommitIndex = 1;

    const res = await call('DELETE', `${BASE}/providers/oauth_prov_fail`);

    expect(res.status).toBe(500);
    // Provider still exists so caller can retry DELETE and finish removing the remaining 150 tokens
    expect(store.providers.has('oauth_prov_fail')).toBe(true);
    expect(store.batches).toHaveLength(2);
    expect(store.batches[0]?.committed).toBe(true);
    expect(store.batches[1]?.committed).toBe(false);
  });

  it('returns 404 without deleting tokens when provider belongs to another publisher or is missing', async () => {
    store.providers.set('oauth_foreign', { publisherId: 'pub_other', name: 'Other' });
    store.tokens.set('tok_foreign', { publisherId: 'pub_other', providerId: 'oauth_foreign' });

    const foreignRes = await call('DELETE', `${BASE}/providers/oauth_foreign`);
    expect(foreignRes.status).toBe(404);
    expect(store.providers.has('oauth_foreign')).toBe(true);
    expect(store.tokens.has('tok_foreign')).toBe(true);
    expect(store.batches).toHaveLength(0);

    const missingRes = await call('DELETE', `${BASE}/providers/oauth_missing`);
    expect(missingRes.status).toBe(404);
    expect(store.batches).toHaveLength(0);
  });

  it('revokes a single OAuth token via DELETE /oauth/tokens/:id', async () => {
    store.tokens.set('tok_single', { publisherId: 'pub_1', providerId: 'oauth_prov_1' });

    const res = await call('DELETE', `${BASE}/tokens/tok_single`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { revoked: true } });
    expect(store.tokens.has('tok_single')).toBe(false);
  });
});
