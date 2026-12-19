import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it } from 'vitest';
import { handleSentientSovereigntyRoutes } from '../../../servers/api/routes/sentient-sovereignty.js';
import {
  countRecentBargeIns,
  forgetUserBelief,
  inspectUserBeliefs,
  recordSessionBargeIn,
  scoreSemanticTurnCues,
} from '../belief-sovereignty.js';

function createMockFirestore(): {
  db: Firestore;
  store: Map<string, Record<string, unknown>>;
} {
  const store = new Map<string, Record<string, unknown>>();
  const makeDoc = (path: string) => ({
    collection: (sub: string) => {
      const prefix = `${path}/${sub}/`;
      return {
        doc: (id: string) => makeDoc(`${prefix}${id}`),
        listDocuments: async () =>
          [...store.keys()]
            .filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
            .map((k) => makeDoc(k)),
      };
    },
    get: async () => ({
      exists: store.has(path),
      data: () => store.get(path),
    }),
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? (store.get(path) ?? {}) : {};
      store.set(path, { ...prev, ...data });
    },
    delete: async () => {
      store.delete(path);
    },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => makeDoc(`${name}/${id}`),
    }),
  } as unknown as Firestore;
  return { db, store };
}

function makeReq(method: string, body?: unknown): IncomingMessage {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const stream = Readable.from(chunks) as unknown as IncomingMessage;
  stream.method = method;
  return stream;
}

function makeRes(): { res: ServerResponse; status: () => number; body: () => unknown } {
  let code = 0;
  let text = '';
  let sent = false;
  const res = {
    get headersSent() {
      return sent;
    },
    writeHead(statusCode: number) {
      code = statusCode;
      sent = true;
      return res;
    },
    end(chunk?: string) {
      if (chunk) text += chunk;
      return res;
    },
  } as unknown as ServerResponse;
  return { res, status: () => code, body: () => (text ? JSON.parse(text) : null) };
}

describe('Sentient Mind S5 — Belief Sovereignty, Barge-In Buffer & Semantic Turn Cues', () => {
  afterEach(() => {
    delete process.env.SENTIENT_BELIEF_SOVEREIGNTY;
  });

  it('maintains byte-identical flag-off parity and validates route payloads when on', async () => {
    const offRes = makeRes();
    expect(
      await handleSentientSovereigntyRoutes(makeReq('GET'), offRes.res, 'sentient/beliefs', 'u_1')
    ).toBe(false);
    expect(offRes.status()).toBe(0);

    process.env.SENTIENT_BELIEF_SOVEREIGNTY = 'on';
    const badDel = makeRes();
    await handleSentientSovereigntyRoutes(
      makeReq('DELETE', { scope: 'item', kind: 'bad_kind', id: 'x' }),
      badDel.res,
      'sentient/beliefs',
      'u_1'
    );
    expect(badDel.status()).toBe(400);

    const sigRes = makeRes();
    await handleSentientSovereigntyRoutes(
      makeReq('POST', {
        utterance: 'Sure, fine, thanks.',
        priorTurnLengths: [120],
        vocalValence: -0.6,
        sessionId: 'sess-barge-route',
        recordBargeIn: true,
      }),
      sigRes.res,
      'sentient/turn-signals',
      'u_1'
    );
    expect(sigRes.status()).toBe(200);
    expect(sigRes.body()).toMatchObject({ success: true, recentBargeIns: 1 });
  });

  it('inspects stored beliefs, surgically forgets one playbook, and wipes all cognitive docs on demand', async () => {
    const { db, store } = createMockFirestore();
    store.set('bogle_users/u_sov/frontier_cognitive/state', {
      schemaVersion: 1,
      userId: 'u_sov',
      updatedAtIso: '2026-12-18T21:00:00Z',
      lastSleepRunIso: null,
      slowBaseline: { energy: 0.6, stress: 0.4, cognitiveLoad: 0.4 },
      fastState: { energy: 0.6, stress: 0.4, cognitiveLoad: 0.4 },
      styleUplift: {
        socratic_question: 0.2,
        direct_reframe: 0.1,
        micro_action: 0.2,
        warm_validation: 0.2,
        intentional_silence: 0.1,
      },
      playbooks: [
        { id: 'pb-1', trigger: 'stress', rule: 'Keep brief', confidence: 0.8 },
        { id: 'pb-2', trigger: 'morning', rule: 'Ask top priority', confidence: 0.9 },
      ],
      cautions: ['Do not rush'],
      intentions: [],
      decisionRules: [],
      nextDayBrief: null,
    });
    store.set('bogle_users/u_sov/frontier_cognitive/narrative', {
      activeChapters: [
        { title: 'Launch 2027', domain: 'work', lastTouchedIso: '2026-12-18T00:00:00Z' },
      ],
    });
    // Plant an arbitrary future document to verify collection-wide erasure (not hardcoded list)
    store.set('bogle_users/u_sov/frontier_cognitive/future_custom_doc', { marker: true });

    const before = await inspectUserBeliefs('u_sov', db);
    expect(before?.playbooks.length).toBe(2);
    expect(before?.narrativeChapterCount).toBe(1);
    expect(before?.voiceSummary).toContain('2 playbooks');

    const one = await forgetUserBelief(
      'u_sov',
      { scope: 'item', kind: 'playbook', id: 'pb-1' },
      db
    );
    expect(one).toEqual({ erased: true, removedCount: 1 });
    const mid = await inspectUserBeliefs('u_sov', db);
    expect(mid?.playbooks.map((p) => p.id)).toEqual(['pb-2']);

    const all = await forgetUserBelief('u_sov', { scope: 'all' }, db);
    expect(all.erased).toBe(true);
    expect(all.removedCount).toBe(3);
    expect(store.has('bogle_users/u_sov/frontier_cognitive/state')).toBe(false);
    expect(store.has('bogle_users/u_sov/frontier_cognitive/narrative')).toBe(false);
    expect(store.has('bogle_users/u_sov/frontier_cognitive/future_custom_doc')).toBe(false);
  });

  it('tracks per-member rolling barge-ins (including >128 char IDs) and scores semantic turn cues', () => {
    const t0 = 1_000_000;
    recordSessionBargeIn('u_alice', 'sess-rolling', t0);
    recordSessionBargeIn('u_alice', 'sess-rolling', t0 + 10_000);
    expect(countRecentBargeIns('u_alice', 'sess-rolling', t0 + 20_000, 90_000)).toBe(2);
    // Different member with identical sessionId string is isolated
    expect(countRecentBargeIns('u_bob', 'sess-rolling', t0 + 20_000, 90_000)).toBe(0);
    expect(countRecentBargeIns('u_alice', 'sess-rolling', t0 + 200_000, 90_000)).toBe(0);

    // 129-character sessionId normalizes identically across record and count
    const longSessionId = 's'.repeat(129);
    recordSessionBargeIn('u_alice', longSessionId, t0);
    expect(countRecentBargeIns('u_alice', longSessionId, t0 + 5_000, 90_000)).toBe(1);

    const withdrawal = scoreSemanticTurnCues('Sure, fine, thanks.', [130], -0.6);
    const warmClose = scoreSemanticTurnCues('Okay, awesome, really appreciate it!', [130], 0.8);
    expect(withdrawal.withdrawalScore).toBeGreaterThan(0.7);
    expect(warmClose.warmCloseScore).toBeGreaterThan(withdrawal.warmCloseScore);
    expect(warmClose.withdrawalScore).toBeLessThan(withdrawal.withdrawalScore);

    const unhedged = scoreSemanticTurnCues(
      'I am 100% definitely going to quit and invest my savings today.',
      [],
      0
    );
    const hedged = scoreSemanticTurnCues(
      'I might quit, unless the risk and downside tradeoff is too high.',
      [],
      0
    );
    expect(unhedged.highStakesConvictionScore).toBeGreaterThan(hedged.highStakesConvictionScore);
  });
});
