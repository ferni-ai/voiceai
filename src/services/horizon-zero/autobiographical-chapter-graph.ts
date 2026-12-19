/**
 * Horizon-Zero H7: Multi-Decade Autobiographical Chapter Graph (pure L3).
 * Segments chronological episodes into chapters via valence/domain shift-points,
 * detects null-calibrated multi-year recurring scripts (>= 2 distinct years),
 * and selects structured past-self anchor IDs without raw prose interpolation.
 * @module services/horizon-zero/autobiographical-chapter-graph
 */

export type ChapterDomain =
  'career' | 'family' | 'health' | 'creative' | 'finance' | 'community' | 'transition';

export type ResolutionOutcome = 'positive' | 'neutral' | 'unresolved';

export interface AutobiographicalEpisode {
  readonly id: string;
  readonly dateIso: string;
  readonly domain: ChapterDomain;
  readonly themeTag: string;
  readonly valence: number;
  readonly intensity: number;
  readonly inflectionScore: number;
  readonly resolutionOutcome?: ResolutionOutcome;
}

export interface ChapterGraphInput {
  readonly episodes: readonly AutobiographicalEpisode[];
  readonly currentMonth: number;
  readonly currentThemeTag: string;
}

interface LifeChapter {
  readonly chapterIndex: number;
  readonly startIso: string;
  readonly endIso: string;
  readonly dominantDomain: ChapterDomain;
  readonly episodeCount: number;
  readonly meanValence: number;
  readonly turningPointEpisodeIds: readonly string[];
}

interface RecurringScript {
  readonly themeTag: string;
  readonly calendarSlot: string;
  readonly slotType: 'month' | 'quarter';
  readonly distinctYearsCount: number;
  readonly yearsObserved: readonly number[];
  readonly meanIntensity: number;
  readonly meanValence: number;
  readonly recurrenceConsistency01: number;
}

interface PastSelfAnchor {
  readonly episodeId: string;
  readonly dateIso: string;
  readonly chapterIndex: number;
  readonly domain: ChapterDomain;
  readonly inflectionScore: number;
  readonly valence: number;
}

interface ChapterGraphReport {
  readonly chapters: readonly LifeChapter[];
  readonly recurringScripts: readonly RecurringScript[];
  readonly activeScriptMatch: RecurringScript | null;
  readonly pastSelfAnchor: PastSelfAnchor | null;
  readonly spanYears: number;
}

interface DatedEpisode {
  readonly ep: AutobiographicalEpisode;
  readonly ts: number;
  readonly year: number;
  readonly month: number;
  readonly quarter: number;
}

const MS_PER_YEAR = 365.25 * 86_400_000;
const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;
const meanOf = (vals: readonly number[]): number =>
  vals.length === 0 ? 0 : vals.reduce((a, b) => a + b, 0) / vals.length;

function parseDated(ep: AutobiographicalEpisode): DatedEpisode {
  const year = Number(ep.dateIso.slice(0, 4));
  const month = Number(ep.dateIso.slice(5, 7));
  const day = Number(ep.dateIso.slice(8, 10));
  return { ep, ts: Date.UTC(year, month - 1, day), year, month, quarter: Math.ceil(month / 3) };
}

function dominantDomainOf(slice: readonly DatedEpisode[]): ChapterDomain {
  const counts = new Map<ChapterDomain, number>();
  for (const d of slice) counts.set(d.ep.domain, (counts.get(d.ep.domain) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
}

function segmentChapters(sorted: readonly DatedEpisode[]): {
  chapters: readonly LifeChapter[];
  chapterById: ReadonlyMap<string, number>;
} {
  const n = sorted.length;
  const win = Math.min(3, Math.max(2, Math.floor(n / 4)));
  const splits = [0];

  for (let i = 2; i <= n - 2; i++) {
    const prev = splits[splits.length - 1]!;
    if (i - prev < 2) continue;
    const before = sorted.slice(Math.max(prev, i - win), i);
    const after = sorted.slice(i, Math.min(n, i + win));
    const shift = Math.abs(
      meanOf(after.map((d) => d.ep.valence)) - meanOf(before.map((d) => d.ep.valence))
    );
    const domainChanged = dominantDomainOf(before) !== dominantDomainOf(after);
    const inflection =
      sorted[i]!.ep.inflectionScore >= 0.7 || sorted[i - 1]!.ep.inflectionScore >= 0.7;
    if (shift >= 0.45 || (domainChanged && (shift >= 0.25 || inflection))) splits.push(i);
  }
  splits.push(n);

  const chapters: LifeChapter[] = [];
  const chapterById = new Map<string, number>();
  for (let c = 0; c < splits.length - 1; c++) {
    const slice = sorted.slice(splits[c]!, splits[c + 1]!);
    for (const d of slice) chapterById.set(d.ep.id, c);
    const turningPointEpisodeIds = slice
      .filter((d) => d.ep.inflectionScore >= 0.7)
      .sort((a, b) => b.ep.inflectionScore - a.ep.inflectionScore || a.ts - b.ts)
      .slice(0, 3)
      .map((d) => d.ep.id);
    chapters.push({
      chapterIndex: c,
      startIso: slice[0]!.ep.dateIso,
      endIso: slice[slice.length - 1]!.ep.dateIso,
      dominantDomain: dominantDomainOf(slice),
      episodeCount: slice.length,
      meanValence: round4(meanOf(slice.map((d) => d.ep.valence))),
      turningPointEpisodeIds,
    });
  }
  return { chapters, chapterById };
}

function buildScripts(
  sorted: readonly DatedEpisode[],
  slotType: 'month' | 'quarter',
  spanCount: number,
  skip: ReadonlySet<string>
): RecurringScript[] {
  const groups = new Map<string, { themeTag: string; slot: string; items: DatedEpisode[] }>();
  for (const d of sorted) {
    if (skip.has(d.ep.themeTag)) continue;
    const slot = slotType === 'month' ? `M${String(d.month).padStart(2, '0')}` : `Q${d.quarter}`;
    const key = `${d.ep.themeTag}::${slot}`;
    const entry = groups.get(key) ?? { themeTag: d.ep.themeTag, slot, items: [] };
    entry.items.push(d);
    groups.set(key, entry);
  }
  const minInt = slotType === 'month' ? 0.55 : 0.6;
  const minCons = slotType === 'month' ? 0.4 : 0.5;
  const out: RecurringScript[] = [];
  for (const { themeTag, slot, items } of groups.values()) {
    const yearsObserved = [...new Set(items.map((d) => d.year))].sort((a, b) => a - b);
    if (yearsObserved.length < 2) continue;
    const meanIntensity = meanOf(items.map((d) => d.ep.intensity));
    const consistency = Math.min(1, yearsObserved.length / Math.max(2, spanCount));
    if (meanIntensity < minInt || consistency < minCons) continue;
    out.push({
      themeTag,
      calendarSlot: slot,
      slotType,
      distinctYearsCount: yearsObserved.length,
      yearsObserved,
      meanIntensity: round4(meanIntensity),
      meanValence: round4(meanOf(items.map((d) => d.ep.valence))),
      recurrenceConsistency01: round4(consistency),
    });
  }
  return out;
}

function selectPastSelfAnchor(
  sorted: readonly DatedEpisode[],
  chapterById: ReadonlyMap<string, number>,
  chapterCount: number,
  themeTag: string
): PastSelfAnchor | null {
  const maxChapter = chapterCount > 1 ? chapterCount - 2 : 0;
  const matched = sorted.filter(
    (d) => d.ep.themeTag === themeTag && (chapterById.get(d.ep.id) ?? 0) <= maxChapter
  );
  const explicitPos = matched.filter((d) => d.ep.resolutionOutcome === 'positive');
  const pool =
    explicitPos.length > 0
      ? explicitPos
      : matched.filter((d) => d.ep.valence >= 0.35 && d.ep.inflectionScore >= 0.65);
  if (pool.length === 0) return null;
  const best = [...pool].sort(
    (a, b) =>
      b.ep.inflectionScore - a.ep.inflectionScore || b.ep.valence - a.ep.valence || a.ts - b.ts
  )[0]!;
  return {
    episodeId: best.ep.id,
    dateIso: best.ep.dateIso,
    chapterIndex: chapterById.get(best.ep.id) ?? 0,
    domain: best.ep.domain,
    inflectionScore: round4(best.ep.inflectionScore),
    valence: round4(best.ep.valence),
  };
}

export function evaluateAutobiographicalChapterGraph(input: ChapterGraphInput): ChapterGraphReport {
  const sorted = input.episodes
    .map(parseDated)
    .sort((a, b) => a.ts - b.ts || a.ep.id.localeCompare(b.ep.id));
  const spanYears = round4((sorted[sorted.length - 1]!.ts - sorted[0]!.ts) / MS_PER_YEAR);
  const spanCount = Math.max(1, sorted[sorted.length - 1]!.year - sorted[0]!.year + 1);

  const { chapters, chapterById } = segmentChapters(sorted);
  const monthScripts = buildScripts(sorted, 'month', spanCount, new Set());
  const quarterScripts = buildScripts(
    sorted,
    'quarter',
    spanCount,
    new Set(monthScripts.map((s) => s.themeTag))
  );
  const recurringScripts = [...monthScripts, ...quarterScripts].sort(
    (a, b) =>
      b.distinctYearsCount - a.distinctYearsCount ||
      b.meanIntensity - a.meanIntensity ||
      a.themeTag.localeCompare(b.themeTag) ||
      a.calendarSlot.localeCompare(b.calendarSlot)
  );

  const mSlot = `M${String(input.currentMonth).padStart(2, '0')}`;
  const qSlot = `Q${Math.ceil(input.currentMonth / 3)}`;
  const activeScriptMatch =
    recurringScripts.find(
      (s) =>
        s.themeTag === input.currentThemeTag &&
        ((s.slotType === 'month' && s.calendarSlot === mSlot) ||
          (s.slotType === 'quarter' && s.calendarSlot === qSlot))
    ) ?? null;

  const pastSelfAnchor = selectPastSelfAnchor(
    sorted,
    chapterById,
    chapters.length,
    input.currentThemeTag
  );
  return { chapters, recurringScripts, activeScriptMatch, pastSelfAnchor, spanYears };
}
