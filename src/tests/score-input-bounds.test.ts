/**
 * Client-reported game results are bounded, and challenge lists check the
 * caller.
 *
 * Before (security review of c1041aceb):
 * - challenge scores and Musical You record scores had no range, a user could
 *   challenge themselves and farm wins, and nothing rate-limited recording.
 * - GET /api/musical/challenges listed anyone's challenges without
 *   credentials.
 *
 * Real routes and services over the shared fake Firestore (K_SERVICE set);
 * the token verifier is mocked, and rateLimit is the real one when a test
 * turns it on.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'http';
import { call, startInstance, type ApiInstance, type Json } from './helpers/api-instances.js';
import { resetFakeFirestore } from './helpers/fake-firestore.js';
import { gameResultFrom, isScore, isOptionalTime } from '../api/routes/score-input.js';

const fake = await vi.hoisted(async () =>
  (await import('./helpers/fake-firestore.js')).newFakeFirestoreState()
);
const limiter = vi.hoisted(() => ({ real: false }));

vi.mock('../utils/firestore-utils.js', async (importOriginal) => {
  const { createFakeFirestore } = await import('./helpers/fake-firestore.js');
  return {
    ...(await importOriginal<typeof import('../utils/firestore-utils.js')>()),
    getFirestoreDb: createFakeFirestore(fake),
  };
});

vi.mock('../api/auth-middleware.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/auth-middleware.js')>();
  return {
    rateLimit: vi.fn((...args: Parameters<typeof actual.rateLimit>) =>
      limiter.real ? actual.rateLimit(...args) : false
    ),
    requireAuth: vi.fn(async (req: IncomingMessage, res: ServerResponse) => {
      const header = req.headers.authorization;
      if (!header?.startsWith('Bearer ')) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return null;
      }
      return { userId: header.slice(7), isAdmin: false };
    }),
  };
});

let api: ApiInstance;

beforeEach(async () => {
  resetFakeFirestore(fake);
  limiter.real = false;
  vi.stubEnv('K_SERVICE', 'api');
  api = await startInstance();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const good = { score: 50, correctAnswers: 4, totalQuestions: 5, timeMs: 900, usedHints: false };
describe('the bounds themselves', () => {
  it('reject NaN, Infinity, negatives and huge values', () => {
    for (const bad of [NaN, Infinity, -Infinity, -1, 1e300, '50', null]) {
      expect(isScore(bad)).toBe(false);
    }
    expect(isOptionalTime(NaN)).toBe(false);
    expect(isOptionalTime(undefined)).toBe(true);
    expect(gameResultFrom({ ...good, score: Infinity })).toBeNull();
    expect(gameResultFrom(good)).toEqual(good);
  });
});

describe('POST /api/musical/record bounds the score', () => {
  const record = async (body: Json) =>
    call(api.musical, 'POST', '/api/musical/record', 'pat', {
      gameType: 'name-that-tune',
      ...body,
    });

  it('rejects a huge or negative score, and negative or fractional counts', async () => {
    for (const body of [
      { score: 1e300 },
      { score: -1 },
      { score: 5, gamesPlayed: -3 },
      { score: 5, bestStreak: 1.5 },
    ]) {
      expect((await record(body)).status).toBe(400);
    }
    const board = await call(
      api.musical,
      'GET',
      '/api/musical/leaderboard',
      null,
      {},
      {
        gameType: 'name-that-tune',
      }
    );
    expect((board.body.leaderboard as { entries: unknown[] }).entries).toEqual([]);
    expect((await record({ score: 5 })).status).toBe(200);
  });
});

describe('POST /api/musical/daily/complete bounds the score', () => {
  it('rejects a huge or negative score', async () => {
    for (const score of [1e300, -1, '9']) {
      const res = await call(api.musical, 'POST', '/api/musical/daily/complete', 'pat', {
        challengeId: 'daily-1',
        score,
      });
      expect(res.status).toBe(400);
    }
  });
});

describe('challenge scores and self-challenges', () => {
  const sendMusical = async (from: string, body: Json) =>
    call(api.musical, 'POST', '/api/musical/challenge', from, {
      challengeeId: 'vic',
      gameType: 'name-that-tune',
      challengerScore: 5,
      ...body,
    });

  it('musical send: out-of-range score or yourself -> 400', async () => {
    expect((await sendMusical('sam', { challengerScore: -1 })).status).toBe(400);
    expect((await sendMusical('sam', { challengerScore: 1e300 })).status).toBe(400);
    expect((await sendMusical('sam', { challengeeId: 'sam' })).status).toBe(400);
    expect((await sendMusical('sam', {})).status).toBe(200);
  });

  it('musical complete: an out-of-range score is 400 and the challenge stays pending', async () => {
    const id = ((await sendMusical('sam', {})).body.challenge as { id: string }).id;
    const res = await call(api.musical, 'POST', `/api/musical/challenge/${id}/complete`, 'vic', {
      score: -10,
    });
    expect(res.status).toBe(400);
    const after = await call(api.musical, 'GET', `/api/musical/challenge/${id}`, null);
    expect((after.body.challenge as { status: string }).status).toBe('pending');
  });
});

describe('the challenge list checks the caller', () => {
  it("musical challenges list: only the caller's own", async () => {
    await call(api.musical, 'POST', '/api/musical/challenge', 'sam', {
      challengeeId: 'bob',
      gameType: 'name-that-tune',
      challengerScore: 5,
    });
    const list = async (caller: string | null) =>
      call(api.musical, 'GET', '/api/musical/challenges', caller, {}, { userId: 'bob' });

    expect((await list(null)).status).toBe(401);
    expect((await list('mallory')).status).toBe(403);
    const own = await list('bob');
    expect(own.status).toBe(200);
    expect((own.body.challenges as unknown[]).length).toBe(1);
  });
});
