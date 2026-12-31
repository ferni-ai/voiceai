import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const firestoreStore = { kind: 'firestore' };
const memoryStore = { kind: 'memory' };

vi.mock('../firestore-store.js', () => ({ getFirestoreStore: () => firestoreStore }));
vi.mock('../in-memory-store.js', () => ({ getDefaultStore: () => memoryStore }));

import { getStore, resetStore } from '../store-factory.js';

const KEYS = ['NODE_ENV', 'K_SERVICE', 'GOOGLE_CLOUD_PROJECT', 'DATABASE_URL'] as const;

describe('store factory: which store a process gets', () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
    resetStore();
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    resetStore();
  });

  it('the dev UI host on Cloud Run (NODE_ENV=staging) reaches Firestore, not memory', async () => {
    process.env.NODE_ENV = 'staging';
    process.env.K_SERVICE = 'ferni-ui-dev';
    process.env.GOOGLE_CLOUD_PROJECT = 'demo-project';
    expect(await getStore()).toBe(firestoreStore);
  });

  it('production with a GCP project reaches Firestore', async () => {
    process.env.NODE_ENV = 'production';
    process.env.GOOGLE_CLOUD_PROJECT = 'demo-project';
    expect(await getStore()).toBe(firestoreStore);
  });

  it('a local run that is not on Cloud Run keeps the in-memory store', async () => {
    process.env.NODE_ENV = 'development';
    process.env.GOOGLE_CLOUD_PROJECT = 'demo-project';
    expect(await getStore()).toBe(memoryStore);
  });
});

describe('memory system store detection on the dev UI host', () => {
  const keys = ['NODE_ENV', 'K_SERVICE', 'GOOGLE_CLOUD_PROJECT', 'MEMORY_STORE_TYPE'] as const;
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of keys) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });
  afterEach(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it('picks Firestore on Cloud Run in staging, memory locally', async () => {
    const { detectStoreType } = await import('../../runtime/store-factory.js');
    process.env.NODE_ENV = 'staging';
    process.env.GOOGLE_CLOUD_PROJECT = 'demo-project';
    expect(detectStoreType()).toBe('memory');
    process.env.K_SERVICE = 'ferni-ui-dev';
    expect(detectStoreType()).toBe('firestore');
  });
});
