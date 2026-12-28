import type { IncomingMessage, ServerResponse } from 'http';
import { describe, expect, it, vi } from 'vitest';
import { handleKeepsakes } from '../keepsakes-route.js';

vi.mock('../auth-middleware.js', () => ({
  requireAuth: vi.fn(async () => ({ userId: 'u1', authMethod: 'firebase' })),
}));

describe('keepsakes-route', () => {
  it('routes /api/keepsakes only when KEEPSAKE_ARTIFACTS is on', async () => {
    const req = { method: 'GET', url: '/api/keepsakes' } as unknown as IncomingMessage;
    const res = { writeHead: vi.fn(), end: vi.fn() } as unknown as ServerResponse;
    const deps = async () => ({
      listCards: async () => [],
      listLetters: async () => [],
      forgottenMatcher: async () => () => false,
    });
    const on = { KEEPSAKE_ARTIFACTS: 'on' };
    expect(await handleKeepsakes(req, res, '/api/keepsakes', { env: {}, deps })).toBe(false);
    expect(await handleKeepsakes(req, res, '/api/keepsakes', { env: on, deps })).toBe(true);
    expect(await handleKeepsakes(req, res, '/api/other', { env: on, deps })).toBe(false);
  });

  it('filters cards and monthly letters against forgotten topics via handleKeepsakes', async () => {
    let body = '';
    const req = { method: 'GET', url: '/api/keepsakes' } as unknown as IncomingMessage;
    const res = {
      writeHead: vi.fn(),
      end: vi.fn((chunk?: string) => {
        if (chunk) body = chunk;
      }),
    } as unknown as ServerResponse;

    const handled = await handleKeepsakes(req, res, '/api/keepsakes', {
      env: { KEEPSAKE_ARTIFACTS: 'on' },
      now: () => new Date('2026-12-14T12:00:00Z'),
      deps: async () => ({
        listCards: async () => [
          {
            sessionId: 's1',
            dateIso: '2026-12-14',
            title: 'What shifted today',
            whatWeNamed: 'Setting a clean work boundary',
            whatShifted: 'Chose focus over guilt',
            oneTinyStep: 'Decline one optional sync',
          },
          {
            sessionId: 's2',
            dateIso: '2026-12-13',
            title: 'What shifted today',
            whatWeNamed: 'Talked about ex-partner',
            whatShifted: 'Moved on',
            oneTinyStep: null,
          },
        ],
        listLetters: async () => [
          {
            userId: 'u1',
            monthLabel: 'December 2026',
            title: 'Who you are becoming (December 2026)',
            paragraphs: ['You protected your mornings this month.'],
            evidenceCount: 2,
          },
          {
            userId: 'u1',
            monthLabel: 'November 2026',
            title: 'Who you are becoming (November 2026)',
            paragraphs: ['You navigated the ex-partner breakup.'],
            evidenceCount: 2,
          },
        ],
        forgottenMatcher: async () => (t: string) => t.toLowerCase().includes('ex-partner'),
      }),
    });

    expect(handled).toBe(true);
    const payload = JSON.parse(body) as {
      cards: Array<{ sessionId: string }>;
      letters: Array<{ monthLabel: string }>;
      asOf: string;
    };
    expect(payload.cards.map((c) => c.sessionId)).toEqual(['s1']);
    expect(payload.letters.map((l) => l.monthLabel)).toEqual(['December 2026']);
    expect(payload.asOf).toBe('2026-12-14T12:00:00.000Z');
  });
});
