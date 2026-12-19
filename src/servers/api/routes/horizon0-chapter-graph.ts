/**
 * Horizon-Zero H7 API Route (mounted synchronously in `spotify.ts`):
 * - POST /spotify/horizon0/chapter-graph
 * Authenticated via `requireAuth`, bounded via `parseJsonBodySafe`, and
 * flag-gated behind `HORIZON0_CHAPTER_GRAPH` (default `off`).
 * @module servers/api/routes/horizon0-chapter-graph
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { requireAuth } from '../../../api/auth-middleware.js';
import { flagOn } from '../../../config/env-flag.js';
import {
  evaluateAutobiographicalChapterGraph,
  type AutobiographicalEpisode,
  type ChapterDomain,
  type ChapterGraphInput,
  type ResolutionOutcome,
} from '../../../services/horizon-zero/autobiographical-chapter-graph.js';
import { parseJsonBodySafe } from '../../../utils/ddos-protection.js';

const PATHNAME = '/spotify/horizon0/chapter-graph';
const ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const TAG_RE = /^[a-z0-9_-]{2,40}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const DOMAINS = new Set<ChapterDomain>([
  'career',
  'family',
  'health',
  'creative',
  'finance',
  'community',
  'transition',
]);
const OUTCOMES = new Set<ResolutionOutcome>(['positive', 'neutral', 'unresolved']);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isUnit = (v: unknown): v is number => isNum(v) && v >= 0 && v <= 1;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isValidIso(s: unknown): s is string {
  if (typeof s !== 'string' || !ISO_RE.test(s)) return false;
  const [y, m, d] = [Number(s.slice(0, 4)), Number(s.slice(5, 7)), Number(s.slice(8, 10))];
  if (y < 1950 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseEpisode(raw: unknown): AutobiographicalEpisode | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const e = raw as Record<string, unknown>;
  const badOutcome =
    e.resolutionOutcome !== undefined &&
    (typeof e.resolutionOutcome !== 'string' ||
      !OUTCOMES.has(e.resolutionOutcome as ResolutionOutcome));
  if (
    badOutcome ||
    typeof e.id !== 'string' ||
    !ID_RE.test(e.id) ||
    !isValidIso(e.dateIso) ||
    typeof e.domain !== 'string' ||
    !DOMAINS.has(e.domain as ChapterDomain) ||
    typeof e.themeTag !== 'string' ||
    !TAG_RE.test(e.themeTag) ||
    !isNum(e.valence) ||
    e.valence < -1 ||
    e.valence > 1 ||
    !isUnit(e.intensity) ||
    !isUnit(e.inflectionScore)
  ) {
    return null;
  }
  return {
    id: e.id,
    dateIso: e.dateIso,
    domain: e.domain as ChapterDomain,
    themeTag: e.themeTag,
    valence: e.valence,
    intensity: e.intensity,
    inflectionScore: e.inflectionScore,
    ...(e.resolutionOutcome !== undefined
      ? { resolutionOutcome: e.resolutionOutcome as ResolutionOutcome }
      : {}),
  };
}

function parseInput(body: Record<string, unknown>): ChapterGraphInput | null {
  if (
    !Array.isArray(body.episodes) ||
    body.episodes.length < 3 ||
    body.episodes.length > 200 ||
    !isNum(body.currentMonth) ||
    !Number.isInteger(body.currentMonth) ||
    body.currentMonth < 1 ||
    body.currentMonth > 12 ||
    typeof body.currentThemeTag !== 'string' ||
    !TAG_RE.test(body.currentThemeTag)
  ) {
    return null;
  }
  const episodes = body.episodes.map(parseEpisode);
  if (episodes.some((ep) => ep === null)) return null;
  return {
    episodes: episodes as AutobiographicalEpisode[],
    currentMonth: body.currentMonth,
    currentThemeTag: body.currentThemeTag,
  };
}

export async function handleHorizon0ChapterGraphRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== PATHNAME) return false;
  if (!flagOn('HORIZON0_CHAPTER_GRAPH')) return false;
  const auth = await requireAuth(req, res);
  if (!auth) return true;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }
  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }
  const input = parseInput(parsed as Record<string, unknown>);
  if (!input) {
    sendJson(res, 400, { error: 'Invalid autobiographical chapter-graph payload' });
    return true;
  }
  sendJson(res, 200, { success: true, report: evaluateAutobiographicalChapterGraph(input) });
  return true;
}
