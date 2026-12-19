import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as bgHold from '../../../utils/minor-care-background-hold.js';
import { handleSentientCouncilRoutes } from '../../../servers/api/routes/sentient-council.js';
import { runDecisionCouncil } from '../decision-council.js';

function createMockFirestore(): {
  db: Firestore;
  store: Map<string, Record<string, unknown>>;
} {
  const store = new Map<string, Record<string, unknown>>();
  const makeDoc = (path: string) => ({
    collection: (sub: string) => ({
      doc: (id: string) => makeDoc(`${path}/${sub}/${id}`),
    }),
    get: async () => ({
      exists: store.has(path),
      data: () => store.get(path),
    }),
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? (store.get(path) ?? {}) : {};
      store.set(path, { ...prev, ...data });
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

describe('Sentient Mind S3 — Test-Time-Compute Decision Council & L5 Plans', () => {
  afterEach(() => {
    delete process.env.SENTIENT_DECISION_COUNCIL;
    vi.restoreAllMocks();
  });

  it('maintains byte-identical flag-off parity and validates payloads and userId match', async () => {
    const offRes = makeRes();
    expect(
      await handleSentientCouncilRoutes(
        makeReq('POST', {}),
        offRes.res,
        '/api/vibe/sentient/deliberate',
        'u_1'
      )
    ).toBe(false);
    expect(offRes.status()).toBe(0);

    process.env.SENTIENT_DECISION_COUNCIL = 'on';
    const mismatchRes = makeRes();
    await handleSentientCouncilRoutes(
      makeReq('POST', { userId: 'u_other' }),
      mismatchRes.res,
      '/api/vibe/sentient/deliberate',
      'u_1'
    );
    expect(mismatchRes.status()).toBe(403);

    const badRes = makeRes();
    await handleSentientCouncilRoutes(
      makeReq('POST', { topic: 'x', domain: 'career', options: [] }),
      badRes.res,
      '/api/vibe/sentient/deliberate',
      'u_1'
    );
    expect(badRes.status()).toBe(400);
  });

  it('blocks sycophancy on unhedged high-stakes choice, prefers reversible plan, and persists deliberation', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    const { db, store } = createMockFirestore();

    const result = await runDecisionCouncil(
      'u_founder',
      {
        topic: 'Leaving salaried role for startup',
        domain: 'career',
        claimConfidence: 0.94,
        supportingEvidenceCount: 1,
        counterEvidenceCount: 0,
        stakes: 0.9,
        domainRegretRate: 0.5,
        horizonDays: 365,
        options: [
          {
            id: 'quit-all-in',
            label: 'Resign immediately without pilot revenue',
            expectedUpside: 0.85,
            downsideRisk: 0.75,
            reversible: false,
            rollbackStep: 'Re-enter job market after 6 months',
            executionSteps: ['Submit notice', 'Incorporate'],
          },
          {
            id: 'pilot-sprint',
            label: 'Negotiate 4-day week and run 60-day paid pilot',
            expectedUpside: 0.78,
            downsideRisk: 0.2,
            reversible: true,
            rollbackStep: 'Return to 5-day schedule if pilot misses target',
            executionSteps: ['Draft 4-day proposal', 'Line up 3 design partners'],
          },
        ],
        nowIso: '2026-12-18T20:15:00Z',
      },
      db
    );

    expect(result.persisted).toBe(true);
    expect(result.sycophancyBlocked).toBe(true);
    expect(result.recommendedOption?.id).toBe('pilot-sprint');
    expect(result.voiceBrief).toContain('pilot');
    const delibDoc = store.get('bogle_users/u_founder/frontier_cognitive/deliberations') as {
      items: Array<{ id: string; recommendedOptionId: string; sycophancyBlocked: boolean }>;
    };
    expect(delibDoc.items[0]?.id).toBe(result.deliberationId);
    expect(delibDoc.items[0]?.recommendedOptionId).toBe('pilot-sprint');
    expect(delibDoc.items[0]?.sycophancyBlocked).toBe(true);
    // Caller-supplied topic/option text must never be written into cognitive-state model directives
    expect(store.has('bogle_users/u_founder/frontier_cognitive/state')).toBe(false);
  });

  it('fails closed on server-side minor/care hold with zero Firestore writes', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockImplementation(async (uid) => uid === 'u_minor');
    const { db, store } = createMockFirestore();

    const base = {
      topic: 'Big move',
      domain: 'life',
      claimConfidence: 0.8,
      supportingEvidenceCount: 2,
      counterEvidenceCount: 1,
      stakes: 0.7,
      domainRegretRate: 0.3,
      horizonDays: 90 as const,
      options: [
        {
          id: 'o1',
          label: 'Test',
          expectedUpside: 0.7,
          downsideRisk: 0.2,
          reversible: true,
          rollbackStep: 'Revert',
          executionSteps: ['Step 1'],
        },
      ],
    };

    const minor = await runDecisionCouncil('u_minor', base, db);
    expect(minor.suppressed).toBe(true);
    expect(minor.persisted).toBe(false);
    expect(store.size).toBe(0);
  });
});
