/**
 * Pure L3:judgment overnight sleep/dream consolidation domain
 * (`SLEEP_DREAM_CONSOLIDATION`).
 *
 * Mirrors human sleep consolidation between calls:
 * 1. Prunes stale, non-recurring open loops (>14d old) so trivial noise fades.
 * 2. Synthesizes recurring caller-grounded themes across >= 2 distinct days
 *    into semantic realizations, rejecting routine daily chatter, forgotten
 *    topics, and dismissed calls.
 * 3. Caps weekly earned realizations at <= 2 with D4-clean friend phrasing and
 *    an organic surfacing mode (`only_when_topic_opens` vs `gentle_mention`).
 *
 * Zero I/O, zero flag reads, zero `any`.
 *
 * @module intelligence/pondering/domain/sleep-consolidation
 */
import { contentWords, isForgotten } from '../../../memory/index.js';
import { callerOnly, type Pondering, type PonderSummary } from '../pondering.js';

type DreamSurfacingMode = 'only_when_topic_opens' | 'gentle_mention';

interface SleepRealization {
  readonly theme: string;
  readonly text: string;
  readonly basis: string;
  readonly distinctDays: number;
  readonly surfacingMode: DreamSurfacingMode;
  readonly earnedScore: number;
}

export interface SleepConsolidationResult {
  readonly realizations: readonly SleepRealization[];
  readonly prunedLoopCount: number;
  readonly consolidatedDays: number;
}

interface SleepConsolidationInput {
  readonly summaries: readonly PonderSummary[];
  readonly today: string;
  readonly dismissed: ReadonlySet<string>;
  readonly avoidedTopics: readonly string[];
  readonly existing?: Pondering;
}

const DAY_MS = 86_400_000;
const MAX_WINDOW_DAYS = 21;
const STALE_LOOP_DAYS = 14;
const MAX_WEEKLY_REALIZATIONS = 2;

const ROUTINE_WORDS = new Set([
  'sleep',
  'slept',
  'weather',
  'laundry',
  'dinner',
  'lunch',
  'breakfast',
  'coffee',
  'today',
  'yesterday',
  'tomorrow',
  'morning',
  'evening',
  'night',
  'week',
  'really',
  'about',
  'their',
  'would',
  'could',
  'should',
  'thing',
  'things',
  'still',
  'going',
  'doing',
  'asked',
  'talked',
  'mentioned',
  'feeling',
]);

const TENSION_MARKERS =
  /\b(?:stressed|drained|stuck|worried|anxious|overwhelmed|tired|exhausted|torn|hard|rough|frustrat(?:ed|ing)|heavy|unsure)\b/i;

function ageDaysOf(date: string, today: string): number {
  const diff = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(diff) ? diff / DAY_MS : Number.POSITIVE_INFINITY;
}

function salientTokens(lines: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const line of lines) {
    for (const word of contentWords(line)) {
      if (word.length >= 4 && !ROUTINE_WORDS.has(word)) out.add(word);
    }
  }
  return out;
}

interface ThemeAccumulator {
  readonly days: Set<string>;
  readonly basisIds: string[];
  latestAgeDays: number;
  hasOpenThread: boolean;
  hasTension: boolean;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function formatRealizationText(theme: string, hasOpenThread: boolean, hasTension: boolean): string {
  if (hasTension && hasOpenThread) {
    return `You've come back to ${theme} a few times recently, and it still feels unresolved.`;
  }
  if (hasOpenThread) {
    return `You've kept circling back to ${theme} across a few calls lately.`;
  }
  return `${theme.charAt(0).toUpperCase()}${theme.slice(1)} has come up across a few of our recent talks.`;
}

/**
 * Pure overnight consolidation pass over recent call summaries.
 * Strictly grounded in caller-only lines and respects dismissals and forgotten topics.
 */
export function consolidateSleepDreams(input: SleepConsolidationInput): SleepConsolidationResult {
  const { today, dismissed, avoidedTopics, existing } = input;
  const recentSummaries = input.summaries
    .filter((s) => {
      const age = ageDaysOf(s.date, today);
      return age >= 0 && age <= MAX_WINDOW_DAYS;
    })
    .map((s) => callerOnly(s, avoidedTopics));

  const distinctCallDays = new Set(recentSummaries.map((s) => s.date).filter(Boolean));
  const themes = new Map<string, ThemeAccumulator>();

  for (const summary of recentSummaries) {
    const age = ageDaysOf(summary.date, today);
    const allLines = [...summary.topics, ...summary.keyPoints, ...summary.openThreads];
    const tokens = salientTokens(allLines);
    const openTokens = salientTokens(summary.openThreads);
    const lineText = allLines.join(' ');
    const summaryHasTension = TENSION_MARKERS.test(lineText);

    for (const token of tokens) {
      let acc = themes.get(token);
      if (!acc) {
        acc = {
          days: new Set(),
          basisIds: [],
          latestAgeDays: age,
          hasOpenThread: false,
          hasTension: false,
        };
        themes.set(token, acc);
      }
      if (summary.date) acc.days.add(summary.date);
      if (!dismissed.has(summary.id) && !acc.basisIds.includes(summary.id)) {
        acc.basisIds.push(summary.id);
      }
      if (age < acc.latestAgeDays) acc.latestAgeDays = age;
      if (openTokens.has(token)) acc.hasOpenThread = true;
      if (summaryHasTension) acc.hasTension = true;
    }
  }

  // Count stale untouched open loops (>14d old whose salient words never recurred on newer days).
  let prunedLoopCount = 0;
  for (const summary of recentSummaries) {
    if (ageDaysOf(summary.date, today) <= STALE_LOOP_DAYS) continue;
    for (const thread of summary.openThreads) {
      const words = [...salientTokens([thread])];
      const recurred = words.some((w) => (themes.get(w)?.days.size ?? 0) >= 2);
      if (!recurred) prunedLoopCount += 1;
    }
  }

  const existingText = [
    ...(existing?.thinkingOf.map((n) => n.text) ?? []),
    ...(existing?.followUps.map((f) => f.text) ?? []),
  ]
    .join(' ')
    .toLowerCase();

  const candidates: SleepRealization[] = [];
  for (const [theme, acc] of themes.entries()) {
    if (acc.days.size < 2) continue;
    if (acc.basisIds.length === 0) continue;
    if (isForgotten(theme, avoidedTopics)) continue;
    if (existingText.includes(theme)) continue;

    const recencyWeight = Math.max(0, 1 - acc.latestAgeDays / MAX_WINDOW_DAYS);
    const dayScore = Math.min(1, acc.days.size / 4);
    const openBonus = acc.hasOpenThread ? 0.35 : 0.1;
    const earnedScore = round3(Math.min(1, dayScore * 0.4 + openBonus + recencyWeight * 0.25));
    const surfacingMode: DreamSurfacingMode =
      acc.hasTension || acc.hasOpenThread ? 'only_when_topic_opens' : 'gentle_mention';

    candidates.push({
      theme,
      text: formatRealizationText(theme, acc.hasOpenThread, acc.hasTension),
      basis: acc.basisIds[0]!,
      distinctDays: acc.days.size,
      surfacingMode,
      earnedScore,
    });
  }

  candidates.sort((a, b) => b.earnedScore - a.earnedScore || b.distinctDays - a.distinctDays);

  return {
    realizations: candidates.slice(0, MAX_WEEKLY_REALIZATIONS),
    prunedLoopCount,
    consolidatedDays: distinctCallDays.size,
  };
}
