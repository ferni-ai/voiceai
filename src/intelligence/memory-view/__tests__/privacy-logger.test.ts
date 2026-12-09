/**
 * Per-module module-load logger spy privacy test for PR 4.2:
 * snapshots every logger call at module load (before Vitest clearMocks)
 * and asserts >= 1 spy hit per logger-bearing module + 0 PII leaks.
 */
import type { Firestore } from '@google-cloud/firestore';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import type { KnownStore } from '../known.js';
import type { ActionStore } from '../actions.js';

interface RecordedLog {
  module: string;
  level: string;
  args: unknown[];
}

const { recordedLogs, routeState } = vi.hoisted(() => ({
  recordedLogs: [] as RecordedLog[],
  routeState: {
    knownStore: null as KnownStore | null,
    actionStore: null as ActionStore | null,
  },
}));

vi.mock('../../../utils/safe-logger.js', () => {
  const makeLogger = (opts?: string | { module?: string }) => {
    const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
    const rec =
      (level: string) =>
      (...args: unknown[]) => {
        recordedLogs.push({ module: mod, level, args });
      };
    return {
      debug: rec('debug'),
      info: rec('info'),
      warn: rec('warn'),
      error: rec('error'),
      child: () => ({
        debug: rec('debug'),
        info: rec('info'),
        warn: rec('warn'),
        error: rec('error'),
      }),
    };
  };
  return {
    createLogger: makeLogger,
    getLogger: () => makeLogger('default'),
  };
});

vi.mock('../../../memory/retrieval/conversation-index.js', () => ({
  removeConversationDocument: vi.fn(async () => undefined),
}));
vi.mock('../../../memory/retrieval/semantic-memory-search.js', () => ({
  removeIndexedMemory: vi.fn(async () => undefined),
}));
vi.mock('../../../api/routes/known-store.js', () => ({
  firestoreKnownStore: new Proxy(
    {},
    {
      get: (_target, prop) => {
        const store = routeState.knownStore;
        if (!store) throw new Error('routeState.knownStore not initialized');
        return Reflect.get(store, prop);
      },
    }
  ),
}));
vi.mock('../../../api/routes/known-action-store.js', () => ({
  firestoreActionStore: new Proxy(
    {},
    {
      get: (_target, prop) => {
        const store = routeState.actionStore;
        if (!store) throw new Error('routeState.actionStore not initialized');
        return Reflect.get(store, prop);
      },
    }
  ),
}));

const { loadKnownView } = await import('../known.js');
const { handleKnownRoutes } = await import('../../../api/routes/known.js');
const { createCanonicalMemoryViewReader } =
  await import('../../../memory/storage/canonical-memory-view-reader.js');
const { createCanonicalMemoryViewActionStore } =
  await import('../../../memory/storage/canonical-memory-view-actions.js');
const { createFakeFirestore, seedClaim, UID } = await import('./canonical-firestore-double.js');

const PII_TOKENS = [
  'Sam Rivera',
  'Mia',
  'Biscuit',
  '555-0192',
  '5550192',
  'sam.rivera@example.com',
  'peanut allergy',
  'Cedar Ridge',
  'retract_sentinel_91',
];

const NOW = new Date('2026-10-15T18:00:00.000Z');

describe('PR 4.2 per-module logger spy privacy invariants', () => {
  it('records >= 1 log hit per logger-bearing module with zero PII leaks across view, routes, and all 4 actions', async () => {
    const db = createFakeFirestore();
    const quoteSpan = {
      speaker: 'caller',
      personaId: 'ferni',
      sourceKind: 'voice_turn',
      sessionId: 's_1',
      turnId: 't_1',
      charSpan: null,
      quoteHash: null,
      quotePreview: 'Sam Rivera said Mia has a peanut allergy; call 555-0192',
      externalUri: null,
      utteredAt: '2026-10-01T12:00:00.000Z',
      kind: 'evidence',
    };

    seedClaim(db, 'c_pii_confirm', {
      subjectId: 'person_mia',
      attribute: 'health_note',
      value: 'Sam Rivera noted Mia peanut allergy and Biscuit checkup',
      sensitive: true,
      provenanceSpan: quoteSpan,
    });
    seedClaim(db, 'c_pii_correct', {
      subjectId: 'self',
      attribute: 'other',
      value: 'Sam Rivera lives near Cedar Ridge',
      provenanceSpan: quoteSpan,
    });
    seedClaim(db, 'c_pii_retract', {
      subjectId: 'self',
      attribute: 'habit',
      value: 'Sam Rivera walked Biscuit with Mia (retract_sentinel_91)',
      provenanceSpan: quoteSpan,
    });
    seedClaim(db, 'c_pii_retract_dep', {
      subjectId: 'person_mia',
      attribute: 'preference',
      value: 'Mia prefers Cedar Ridge trails with Biscuit',
      derivedFromIds: ['c_pii_retract'],
      provenanceSpan: quoteSpan,
    });
    seedClaim(db, 'c_pii_forget', {
      subjectId: 'self',
      attribute: 'other',
      value: 'Sam Rivera scheduled Biscuit vet checkup',
      provenanceSpan: quoteSpan,
    });
    db.docs.set(`bogle_users/${UID}/ontology_predictions/p_pii`, {
      kind: 'anticipation',
      horizon: 'short_term',
      summary: 'Follow up with sam.rivera@example.com about Biscuit',
      probability: 0.8,
      status: 'active',
      createdAt: '2026-10-01T12:00:00.000Z',
      forgottenAt: null,
    });

    const reader = createCanonicalMemoryViewReader(() => db as unknown as Firestore);
    const canonicalActions = createCanonicalMemoryViewActionStore(() => db as unknown as Firestore);
    let failForgotten = false;

    const knownStore: KnownStore = {
      facts: async () => [],
      worldFacts: async () => [],
      // Trigger MemoryView's unread() warning path with no PII in the error message.
      mindModel: async () => Promise.reject(new Error('transient mind read failure')),
      pondering: async () => null,
      summaryDays: async () => new Map(),
      forgotten: async () => {
        if (failForgotten) throw new Error('transient forgotten read failure');
        return [];
      },
      canonicalClaims: reader.canonicalClaims,
      canonicalPredictions: reader.canonicalPredictions,
    };
    const actionStore: ActionStore = {
      forgetFact: async () => null,
      correctFact: async () => ({ kind: 'not-found' }),
      world: {
        listOpen: async () => [],
        apply: async () => undefined,
        get: async () => null,
        forget: async () => undefined,
      },
      updateMind: async () => false,
      updatePondering: async () => false,
      forgetTopic: async () => ({ kind: 'forgotten' }),
      canonical: canonicalActions,
    };
    routeState.knownStore = knownStore;
    routeState.actionStore = actionStore;

    // 1. Direct loadKnownView with canonical mode on (hits MemoryView, CanonicalMemoryViewReader, CanonicalMemoryView).
    await loadKnownView(UID, knownStore, {
      now: NOW,
      env: { MEMORY_VIEW: 'on', MEMORY_VIEW_CANONICAL: 'on', MEMORY_VIEW_PONDERING: 'off' },
    });

    // 2. HTTP routes GET /api/memories/known + POST all 4 canonical actions + error path (hits KnownAPI + CanonicalMemoryActions + CanonicalMemoryViewActions).
    const prevView = process.env.MEMORY_VIEW;
    const prevCanonical = process.env.MEMORY_VIEW_CANONICAL;
    process.env.MEMORY_VIEW = 'on';
    process.env.MEMORY_VIEW_CANONICAL = 'on';

    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (!(await handleKnownRoutes(req, res, url.pathname, url))) {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => {
      server.listen(0, () => {
        resolve();
      });
    });

    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const headers = { 'content-type': 'application/json', 'x-firebase-uid': UID };

      const getRes = await fetch(`${base}/api/memories/known`, { headers });
      expect(getRes.status).toBe(200);

      const postAction = async (id: string, body: Record<string, unknown>): Promise<number> => {
        const res = await fetch(`${base}/api/memories/known/claim/${id}`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        });
        return res.status;
      };

      expect(await postAction('c_pii_confirm', { action: 'confirm' })).toBe(200);
      expect(
        await postAction('c_pii_correct', {
          action: 'correct',
          value: 'Sam Rivera moved near Mia at Cedar Ridge',
        })
      ).toBe(200);
      expect(await postAction('c_pii_retract', { action: 'retract' })).toBe(200);
      expect(await postAction('c_pii_forget', { action: 'hard_forget' })).toBe(200);

      // Exercise KnownAPI error logging path (503/500 with safe non-PII message).
      failForgotten = true;
      const errRes = await fetch(`${base}/api/memories/known`, { headers });
      expect(errRes.status).toBe(503);
    } finally {
      process.env.MEMORY_VIEW = prevView;
      process.env.MEMORY_VIEW_CANONICAL = prevCanonical;
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }

    const requiredModules = [
      'MemoryView',
      'KnownAPI',
      'CanonicalMemoryView',
      'CanonicalMemoryActions',
      'CanonicalMemoryViewReader',
      'CanonicalMemoryViewActions',
    ];

    for (const mod of requiredModules) {
      const hits = recordedLogs.filter((entry) => entry.module === mod);
      expect(hits.length, `expected >= 1 log hit for ${mod}`).toBeGreaterThanOrEqual(1);
    }

    const serialized = JSON.stringify(recordedLogs);
    for (const token of PII_TOKENS) {
      expect(serialized, `PII token leaked in logs: ${token}`).not.toContain(token);
    }
  });
});
