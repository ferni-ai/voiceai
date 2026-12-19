import type { IncomingMessage, ServerResponse } from 'http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetAllInsights = vi.fn<() => unknown[]>();
const mockDetectGrowth = vi.fn();
const mockGetStats = vi.fn(() => ({ totalInsights: 0 }));

vi.mock('../../../services/growth-visibility-engine.js', () => ({
  getGrowthVisibilityEngine: () => ({
    detectGrowth: mockDetectGrowth,
    getAllInsights: mockGetAllInsights,
    getStats: mockGetStats,
  }),
}));

vi.mock('../../helpers.js', () => ({
  requireUserId: () => 'person-test-1',
  sendJSON: (res: ServerResponse, body: unknown, status = 200) => {
    res.statusCode = status;
    res.end(JSON.stringify(body));
  },
  sendJSONCached: (res: ServerResponse, body: unknown, _maxAge = 60, status = 200) => {
    res.statusCode = status;
    res.end(JSON.stringify(body));
  },
}));

const { handleGrowthRoutes } = await import('../growth.js');

function fakeReqRes(
  method = 'GET',
  url = '/api/journal/growth'
): {
  req: IncomingMessage;
  res: ServerResponse;
  json: () => Record<string, unknown>;
} {
  let raw = '';
  const req = { method, url } as IncomingMessage;
  const res = {
    statusCode: 200,
    end(chunk?: string) {
      if (chunk) raw += chunk;
    },
  } as unknown as ServerResponse;
  return {
    req,
    res,
    json: () => JSON.parse(raw) as Record<string, unknown>,
  };
}

describe('GET /api/journal/growth', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('formats GrowthEvidence objects into readable text instead of [object Object]', async () => {
    const end = new Date('2026-12-16T09:05:00.000Z');
    mockGetAllInsights.mockReturnValue([
      {
        id: 'insight-1',
        type: 'consistency_improvement',
        userId: 'person-test-1',
        area: 'morning check-ins',
        before: 'Checked in once a week',
        after: 'Checked in four mornings running',
        evidence: [
          {
            type: 'behavior',
            timestamp: new Date('2026-12-14T09:00:00.000Z'),
            description: 'Checked in Monday and Tuesday mornings.',
          },
          {
            type: 'explicit_statement',
            timestamp: end,
            description: 'Noted feeling steadier starting the day together.',
          },
        ],
        timespan: {
          start: new Date('2026-12-10T09:00:00.000Z'),
          end,
          durationDays: 6,
        },
        confidence: 0.85,
        surfaced: true,
      },
    ]);
    mockGetStats.mockReturnValue({ totalInsights: 1 });

    const { req, res, json } = fakeReqRes();
    const handled = await handleGrowthRoutes(
      req,
      res,
      '/api/journal/growth',
      new URL('https://app.ferni.ai/api/journal/growth')
    );

    expect(handled).toBe(true);
    expect(res.statusCode).toBe(200);
    const body = json();
    const entries = body.entries as Array<{
      id: string;
      date: string;
      title: string;
      content: string;
      type: string;
    }>;
    expect(entries).toHaveLength(1);
    expect(entries[0]?.content).not.toContain('[object Object]');
    expect(entries[0]?.content).toBe(
      'Checked in Monday and Tuesday mornings. Noted feeling steadier starting the day together.'
    );
    expect(entries[0]?.date).toBe('2026-12-16T09:05:00.000Z');
    expect(entries[0]?.type).toBe('milestone');
  });

  it('prefers reflection text, falls back to before/after when evidence is empty, and maps userReaction=resonated to celebration', async () => {
    const end = new Date('2026-12-16T10:00:00.000Z');
    mockGetAllInsights.mockReturnValue([
      {
        id: 'insight-2',
        type: 'self_awareness',
        userId: 'person-test-1',
        area: 'boundaries',
        before: 'Said yes immediately',
        after: 'Pauses before agreeing',
        evidence: [],
        timespan: { start: end, end, durationDays: 1 },
        confidence: 0.9,
        surfaced: true,
        userReaction: 'resonated',
        reflection: 'You caught yourself pausing before saying yes.',
      },
      {
        id: 'insight-3',
        type: 'pattern_break',
        userId: 'person-test-1',
        area: 'evening wind-down',
        before: 'Scrolled past midnight',
        after: 'Put the phone away by 10 pm',
        evidence: [],
        timespan: {
          start: new Date('2026-12-15T10:00:00.000Z'),
          end: new Date('2026-12-15T10:00:00.000Z'),
          durationDays: 1,
        },
        confidence: 0.8,
        surfaced: true,
      },
    ]);
    mockGetStats.mockReturnValue({ totalInsights: 2 });

    const { req, res, json } = fakeReqRes();
    await handleGrowthRoutes(
      req,
      res,
      '/api/journal/growth',
      new URL('https://app.ferni.ai/api/journal/growth')
    );

    const entries = json().entries as Array<{ id: string; content: string; type: string }>;
    expect(entries[0]).toMatchObject({
      id: 'insight-2',
      content: 'You caught yourself pausing before saying yes.',
      type: 'celebration',
    });
    expect(entries[1]).toMatchObject({
      id: 'insight-3',
      content: 'Scrolled past midnight → Put the phone away by 10 pm',
      type: 'pattern',
    });
  });

  it('handles null/malformed evidence, legacy strings, invalid Dates, Firestore Timestamps, and missing area without throwing', async () => {
    const tsDate = new Date('2026-12-16T08:00:00.000Z');
    mockGetAllInsights.mockReturnValue([
      {
        id: 'insight-ts',
        type: 'depth_increase',
        userId: 'person-test-1',
        area: '  honesty  ',
        before: '',
        after: '',
        evidence: [
          null,
          undefined,
          'Legacy string evidence.',
          { description: 42 },
          { description: '  Valid description.  ' },
        ],
        timespan: {
          start: tsDate,
          end: {
            _date: tsDate,
            toDate() {
              return this._date;
            },
          },
          durationDays: 1,
        },
        confidence: 0.7,
        surfaced: true,
        reactions: { resonated: true },
      },
      {
        id: 'insight-bad-date',
        type: 'topic_comfort',
        userId: 'person-test-1',
        area: undefined,
        before: 'Only before',
        after: '',
        evidence: undefined,
        timespan: { start: new Date('invalid'), end: new Date('invalid'), durationDays: 0 },
        confidence: 0.5,
        surfaced: true,
      },
      {
        id: 'insight-string-date',
        type: 'emotional_regulation',
        userId: 'person-test-1',
        area: '  calm under pressure  ',
        before: '',
        after: '',
        evidence: [],
        timespan: {
          start: '2026-12-16T07:00:00.000Z',
          end: '2026-12-16T07:00:00.000Z',
          durationDays: 1,
        },
        confidence: 0.6,
        surfaced: true,
      },
    ]);
    mockGetStats.mockReturnValue({ totalInsights: 3 });

    const { req, res, json } = fakeReqRes();
    await handleGrowthRoutes(
      req,
      res,
      '/api/journal/growth',
      new URL('https://app.ferni.ai/api/journal/growth')
    );

    expect(res.statusCode).toBe(200);
    const entries = json().entries as Array<{
      id: string;
      date: string;
      content: string;
      type: string;
    }>;
    expect(entries.map((e) => e.id)).toEqual([
      'insight-ts',
      'insight-string-date',
      'insight-bad-date',
    ]);
    expect(entries[0]).toMatchObject({
      date: '2026-12-16T08:00:00.000Z',
      content: 'Legacy string evidence. Valid description.',
      type: 'celebration',
    });
    expect(entries[1]).toMatchObject({
      date: '2026-12-16T07:00:00.000Z',
      content: 'calm under pressure',
      type: 'insight',
    });
    expect(entries[2]).toMatchObject({
      date: '',
      content: '',
      type: 'insight',
    });
  });
});
