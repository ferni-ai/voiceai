import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  evaluateAutobiographicalChapterGraph,
  type AutobiographicalEpisode,
} from '../autobiographical-chapter-graph.js';

const { requireAuthMock } = vi.hoisted(() => ({
  requireAuthMock: vi.fn(),
}));

vi.mock('../../../api/auth-middleware.js', () => ({
  requireAuth: requireAuthMock,
}));

import { handleHorizon0ChapterGraphRoutes } from '../../../servers/api/routes/horizon0-chapter-graph.js';

const MULTI_YEAR_EPISODES: AutobiographicalEpisode[] = [
  {
    id: 'ep-2024-03-launch',
    dateIso: '2024-03-14',
    domain: 'career',
    themeTag: 'overcommitment',
    valence: 0.65,
    intensity: 0.72,
    inflectionScore: 0.88,
    resolutionOutcome: 'positive',
  },
  {
    id: 'ep-2024-10-burnout',
    dateIso: '2024-10-18',
    domain: 'career',
    themeTag: 'overcommitment',
    valence: -0.6,
    intensity: 0.85,
    inflectionScore: 0.74,
    resolutionOutcome: 'unresolved',
  },
  {
    id: 'ep-2025-04-move',
    dateIso: '2025-04-05',
    domain: 'family',
    themeTag: 'relocation',
    valence: 0.72,
    intensity: 0.78,
    inflectionScore: 0.91,
    resolutionOutcome: 'positive',
  },
  {
    id: 'ep-2025-10-crunch',
    dateIso: '2025-10-11',
    domain: 'family',
    themeTag: 'overcommitment',
    valence: -0.52,
    intensity: 0.81,
    inflectionScore: 0.7,
    resolutionOutcome: 'neutral',
  },
  {
    id: 'ep-2026-02-sabbatical',
    dateIso: '2026-02-20',
    domain: 'creative',
    themeTag: 'craft_focus',
    valence: 0.82,
    intensity: 0.66,
    inflectionScore: 0.84,
    resolutionOutcome: 'positive',
  },
  {
    id: 'ep-2026-10-stretch',
    dateIso: '2026-10-09',
    domain: 'creative',
    themeTag: 'overcommitment',
    valence: -0.45,
    intensity: 0.79,
    inflectionScore: 0.62,
    resolutionOutcome: 'unresolved',
  },
];

function makeReq(method: string, body?: unknown): IncomingMessage {
  const payload = body === undefined ? '' : JSON.stringify(body);
  const stream = Readable.from(payload ? [Buffer.from(payload)] : []);
  return Object.assign(stream, {
    method,
    headers: { 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
  }) as unknown as IncomingMessage;
}

function makeRes() {
  let status = 0;
  let body = '';
  let headersSent = false;
  const res = {
    get headersSent() {
      return headersSent;
    },
    writeHead(code: number) {
      status = code;
      headersSent = true;
      return res;
    },
    end(chunk?: string) {
      if (chunk) body += chunk;
      headersSent = true;
      return res;
    },
  } as unknown as ServerResponse;
  return {
    res,
    getStatus: () => status,
    getJson: () => JSON.parse(body) as Record<string, unknown>,
  };
}

afterEach(() => {
  delete process.env.HORIZON0_CHAPTER_GRAPH;
  requireAuthMock.mockReset();
});

describe('Horizon-Zero H7 autobiographical chapter graph', () => {
  it('segments multi-year narrative chapters, detects recurring October scripts, and returns past-self anchor ID', () => {
    const report = evaluateAutobiographicalChapterGraph({
      episodes: MULTI_YEAR_EPISODES,
      currentMonth: 10,
      currentThemeTag: 'overcommitment',
    });

    expect(report.chapters.length).toBeGreaterThanOrEqual(2);
    expect(report.chapters[0]!.dominantDomain).toBe('career');
    expect(report.chapters[0]!.turningPointEpisodeIds).toContain('ep-2024-03-launch');
    expect(report.spanYears).toBeGreaterThan(2.5);

    expect(report.activeScriptMatch).not.toBeNull();
    expect(report.activeScriptMatch?.slotType).toBe('month');
    expect(report.activeScriptMatch?.calendarSlot).toBe('M10');
    expect(report.activeScriptMatch?.distinctYearsCount).toBe(3);
    expect(report.activeScriptMatch?.yearsObserved).toEqual([2024, 2025, 2026]);

    expect(report.pastSelfAnchor?.episodeId).toBe('ep-2024-03-launch');
    expect(report.pastSelfAnchor?.chapterIndex).toBe(0);
  });

  it('produces zero recurring scripts on single-year clusters or sparse non-repeating themes', () => {
    const singleYearEpisodes: AutobiographicalEpisode[] = [
      {
        id: 'sy-1',
        dateIso: '2026-01-10',
        domain: 'health',
        themeTag: 'sleep_debt',
        valence: -0.3,
        intensity: 0.75,
        inflectionScore: 0.4,
      },
      {
        id: 'sy-2',
        dateIso: '2026-01-24',
        domain: 'health',
        themeTag: 'sleep_debt',
        valence: -0.4,
        intensity: 0.8,
        inflectionScore: 0.5,
      },
      {
        id: 'sy-3',
        dateIso: '2026-05-11',
        domain: 'finance',
        themeTag: 'tax_prep',
        valence: 0.2,
        intensity: 0.6,
        inflectionScore: 0.3,
      },
    ];

    const report = evaluateAutobiographicalChapterGraph({
      episodes: singleYearEpisodes,
      currentMonth: 1,
      currentThemeTag: 'sleep_debt',
    });

    expect(report.recurringScripts).toEqual([]);
    expect(report.activeScriptMatch).toBeNull();
  });

  it('enforces flag-off parity, authentication, validation, and 200 OK route behavior', async () => {
    const path = '/spotify/horizon0/chapter-graph';

    // Flag off -> false, untouched response
    const offRes = makeRes();
    expect(await handleHorizon0ChapterGraphRoutes(makeReq('POST', {}), offRes.res, path)).toBe(
      false
    );
    expect(offRes.getStatus()).toBe(0);

    process.env.HORIZON0_CHAPTER_GRAPH = 'on';

    // Unauthenticated -> 401 handled by requireAuth
    requireAuthMock.mockImplementationOnce(async (_req, res: ServerResponse) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return null;
    });
    const unauthRes = makeRes();
    expect(await handleHorizon0ChapterGraphRoutes(makeReq('POST', {}), unauthRes.res, path)).toBe(
      true
    );
    expect(unauthRes.getStatus()).toBe(401);

    // Invalid calendar date / payload -> 400
    requireAuthMock.mockResolvedValue({ userId: 'u-1' });
    const badRes = makeRes();
    await handleHorizon0ChapterGraphRoutes(
      makeReq('POST', {
        episodes: [
          { ...MULTI_YEAR_EPISODES[0], dateIso: '2024-02-30' },
          MULTI_YEAR_EPISODES[1],
          MULTI_YEAR_EPISODES[2],
        ],
        currentMonth: 10,
        currentThemeTag: 'overcommitment',
      }),
      badRes.res,
      path
    );
    expect(badRes.getStatus()).toBe(400);

    // Valid POST -> 200 with activeScriptMatch
    const okRes = makeRes();
    await handleHorizon0ChapterGraphRoutes(
      makeReq('POST', {
        episodes: MULTI_YEAR_EPISODES,
        currentMonth: 10,
        currentThemeTag: 'overcommitment',
      }),
      okRes.res,
      path
    );
    expect(okRes.getStatus()).toBe(200);
    const body = okRes.getJson();
    expect(body.success).toBe(true);
    expect(
      (body.report as { activeScriptMatch: { calendarSlot: string } }).activeScriptMatch
        .calendarSlot
    ).toBe('M10');
  });
});
