import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handleHorizon0SealedMediationRoutes } from '../../../servers/api/routes/horizon0-sealed-mediation.js';
import { SealedMediationCoordinator } from '../sealed-mediation-session.js';

function makeMockReq(method: string, body?: unknown): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.headers = { 'content-type': 'application/json' };
  process.nextTick(() => {
    if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)));
    req.emit('end');
  });
  return req;
}

function makeMockRes() {
  let statusCode = 0;
  let rawBody = '';
  const resObj = {
    headersSent: false,
    writeHead(code: number) {
      statusCode = code;
      resObj.headersSent = true;
      return resObj;
    },
    end(chunk?: string) {
      if (chunk) rawBody += chunk;
      return resObj;
    },
  };
  return {
    res: resObj as unknown as ServerResponse,
    status: () => statusCode,
    body: () => (rawBody ? JSON.parse(rawBody) : null),
  };
}

describe('Horizon-Zero H3 — Two-Party Sealed-Submission Mediation Sessions', () => {
  afterEach(() => {
    delete process.env.HORIZON0_SEALED_MEDIATION;
  });

  it('isolates submissions by separate authenticated participants, blocks outsiders with 403, and settles without echoing raw weights', async () => {
    process.env.HORIZON0_SEALED_MEDIATION = 'on';
    const coord = new SealedMediationCoordinator();
    const path = '/api/ambient-mode/horizon0/sealed-mediation';

    // 1. Alice creates session inviting Bob
    const createRes = makeMockRes();
    await handleHorizon0SealedMediationRoutes(
      makeMockReq('POST', {
        action: 'create',
        partyBUserId: 'bob',
        issues: ['morning', 'evening'],
        candidates: [
          {
            id: 'split_50',
            partyAScores: { morning: 0.5, evening: 0.5 },
            partyBScores: { morning: 0.5, evening: 0.5 },
          },
          {
            id: 'win_win',
            partyAScores: { morning: 0.95, evening: 0.15 },
            partyBScores: { morning: 0.15, evening: 0.95 },
          },
        ],
      }),
      createRes.res,
      path,
      'alice',
      coord
    );
    expect(createRes.status()).toBe(200);
    const sessionId = createRes.body().session.sessionId as string;
    expect(sessionId).toMatch(/^[a-f0-9]{32}$/);

    // 2. Outsider Eve gets 403 on submit and status
    const eveRes = makeMockRes();
    await handleHorizon0SealedMediationRoutes(
      makeMockReq('POST', { action: 'status', sessionId }),
      eveRes.res,
      path,
      'eve',
      coord
    );
    expect(eveRes.status()).toBe(403);

    // 3. Alice submits only Alice's profile
    const aliceSub = makeMockRes();
    await handleHorizon0SealedMediationRoutes(
      makeMockReq('POST', {
        action: 'submit',
        sessionId,
        profile: { reservationUtility: 0.4123, issueWeights: { morning: 0.8765, evening: 0.1235 } },
      }),
      aliceSub.res,
      path,
      'alice',
      coord
    );
    expect(aliceSub.status()).toBe(200);
    expect(aliceSub.body().session.status).toBe('awaiting_counterparty');
    expect(JSON.stringify(aliceSub.body())).not.toContain('0.8765');

    // 4. Bob submits only Bob's profile -> settles immediately to win_win
    const bobSub = makeMockRes();
    await handleHorizon0SealedMediationRoutes(
      makeMockReq('POST', {
        action: 'submit',
        sessionId,
        profile: { reservationUtility: 0.4277, issueWeights: { morning: 0.1414, evening: 0.8586 } },
      }),
      bobSub.res,
      path,
      'bob',
      coord
    );
    expect(bobSub.status()).toBe(200);
    expect(bobSub.body().session.status).toBe('settled');
    expect(bobSub.body().session.outcome.recommendedProposalId).toBe('win_win');
    expect(JSON.stringify(bobSub.body())).not.toContain('0.8765');
    expect(JSON.stringify(bobSub.body())).not.toContain('0.8586');

    // 5. Alice queries status -> sees settled win_win, no raw weights
    const aliceStatus = makeMockRes();
    await handleHorizon0SealedMediationRoutes(
      makeMockReq('POST', { action: 'status', sessionId }),
      aliceStatus.res,
      path,
      'alice',
      coord
    );
    expect(aliceStatus.status()).toBe(200);
    expect(aliceStatus.body().session.outcome.recommendedProposalId).toBe('win_win');
  });

  it('enforces flag-off parity and declines disjoint BATNAs cleanly', async () => {
    delete process.env.HORIZON0_SEALED_MEDIATION;
    const offRes = makeMockRes();
    expect(
      await handleHorizon0SealedMediationRoutes(
        makeMockReq('POST', { action: 'create' }),
        offRes.res,
        '/api/ambient-mode/horizon0/sealed-mediation',
        'alice'
      )
    ).toBe(false);

    const coord = new SealedMediationCoordinator();
    const created = coord.createSession(
      'a',
      'b',
      ['x'],
      [{ id: 'c1', partyAScores: { x: 0.5 }, partyBScores: { x: 0.5 } }]
    );
    coord.submitProfile(created.sessionId, 'a', {
      reservationUtility: 0.7,
      issueWeights: { x: 1 },
    });
    const settled = coord.submitProfile(created.sessionId, 'b', {
      reservationUtility: 0.7,
      issueWeights: { x: 1 },
    });
    expect(settled.ok).toBe(true);
    if (settled.ok) {
      expect(settled.view.outcome?.zopaExists).toBe(false);
      expect(settled.view.outcome?.recommendedProposalId).toBeNull();
    }
  });
});
