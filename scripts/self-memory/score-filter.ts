/**
 * Scores FERNI_SELF_MEMORY's filter on the fictional labelled set (labelled-facts.ts): which facts
 * it drops, and whether each drop is right. Measure-first: the flag stays off; this is evidence
 * for whether it should default on.
 *
 * The filter is planRetractions (agents/personas/ledger-retraction.ts): the checks the flag adds
 * when a fact is saved (not his life, the caller's people and pets, what his biography rules
 * out), run here on one fact at a time with that fact's caller names.
 *
 * The biography check asks a model. Without --model it isn't run and every fact passes it, so
 * the tables show the other two checks alone; with --model it asks the configured model (twice
 * per fact, as the save path does) and names it under the tables. Every fact here is invented.
 *
 * Each set is scored twice: SELF_MEMORY_OWN_FACTS off (as on main) and on (#4763). The second set
 * (labelled-facts-after.ts) was written after those rules, so it isn't the set they were fit to.
 *
 *   npx tsx scripts/self-memory/score-filter.ts [--model]
 */
import { pathToFileURL } from 'node:url';
import { biographyCore } from '../../src/agents/personas/life-ledger.js';
import {
  planRetractions,
  type RetractionReason,
} from '../../src/agents/personas/ledger-retraction.js';
import { LABELLED_AFTER } from './labelled-facts-after.js';
import { LABELLED, type Labelled, type Truth } from './labelled-facts.js';

export type Ask = (system: string, input: string) => Promise<string>;
/** The model the biography check asks: askModel's choice in life-ledger.ts (a test pins the two). */
export const LEDGER_MODEL = process.env.LIFE_LEDGER_MODEL || 'gemini-3.5-flash-lite';
/** The biography check with no model: it rules nothing out. */
export const NO_MODEL: Ask = async () => 'NONE';

export interface Scored extends Labelled {
  /** Why the filter drops it, or null when it keeps it. */
  dropped: RetractionReason | null;
}

/**
 * `ask` undefined means the configured model, as on the save path; pass NO_MODEL to skip it.
 * `own`: SELF_MEMORY_OWN_FACTS's rules (default: the flag).
 */
export async function scoreFilter(
  items: readonly Labelled[],
  biography: string,
  ask: Ask | undefined,
  own?: boolean
): Promise<Scored[]> {
  const out: Scored[] = [];
  for (const item of items) {
    const [drop] = await planRetractions(
      [{ id: '0', fact: item.fact }],
      item.callerNames,
      biography,
      'Ferni',
      ask,
      own
    );
    out.push({ ...item, dropped: drop?.reason ?? null });
  }
  return out;
}

export interface Tally {
  correctDrops: number;
  wrongDrops: number;
  misses: number;
  correctKeeps: number;
}

export function tally(scored: readonly Scored[]): Tally {
  const t: Tally = { correctDrops: 0, wrongDrops: 0, misses: 0, correctKeeps: 0 };
  for (const s of scored) {
    const keep = s.truth === 'his-life';
    if (s.dropped) t[keep ? 'wrongDrops' : 'correctDrops'] += 1;
    else t[keep ? 'correctKeeps' : 'misses'] += 1;
  }
  return t;
}

const TRUTHS: readonly Truth[] = ['his-life', 'caller-leak', 'not-his-life'];
const REASONS: readonly RetractionReason[] = [
  'not-his-life',
  'callers',
  'not-in-biography',
  'biography',
];
const pct = (n: number, of: number): string =>
  of === 0 ? 'n/a' : `${Math.round((100 * n) / of)}%`;

/**
 * The tables for the PR body: by truth, the tally, by reason, then each wrong drop and miss.
 * `model` is the biography check's model, or null when it wasn't run.
 */
export function tables(scored: readonly Scored[], model: string | null): string {
  const t = tally(scored);
  const rows = [
    '| truth | facts | dropped | kept |',
    '|---|---:|---:|---:|',
    ...TRUTHS.map((truth) => {
      const of = scored.filter((s) => s.truth === truth);
      const dropped = of.filter((s) => s.dropped).length;
      return `| ${truth} | ${of.length} | ${dropped} | ${of.length - dropped} |`;
    }),
    '',
    '| correct drops | wrong drops | misses | correct keeps | precision | recall |',
    '|---:|---:|---:|---:|---:|---:|',
    `| ${t.correctDrops} | ${t.wrongDrops} | ${t.misses} | ${t.correctKeeps} | ` +
      `${pct(t.correctDrops, t.correctDrops + t.wrongDrops)} | ${pct(t.correctDrops, t.correctDrops + t.misses)} |`,
    '',
    '| reason | drops | right | wrong |',
    '|---|---:|---:|---:|',
    ...REASONS.map((reason) => {
      const of = scored.filter((s) => s.dropped === reason);
      const wrong = of.filter((s) => s.truth === 'his-life').length;
      const note = reason === 'biography' && !model ? ' (not run: no model)' : '';
      return `| ${reason}${note} | ${of.length} | ${of.length - wrong} | ${wrong} |`;
    }),
  ];
  const list = (title: string, of: Scored[]): string[] =>
    of.length === 0
      ? []
      : ['', `${title}:`, ...of.map((s) => `- [${s.dropped ?? s.truth}] ${s.fact}`)];
  return [
    ...rows,
    ...(model ? ['', `Biography check model: ${model}`] : []),
    ...list(
      'Wrong drops',
      scored.filter((s) => s.dropped && s.truth === 'his-life')
    ),
    ...list(
      'Misses',
      scored.filter((s) => !s.dropped && s.truth !== 'his-life')
    ),
  ].join('\n');
}

async function main(): Promise<void> {
  const useModel = process.argv.includes('--model');
  const biography = await biographyCore('ferni');
  if (!biography) throw new Error('biography-core.md not found; run from the repo root');
  const sets = [
    ['labelled set', LABELLED],
    ['set written after the rules', LABELLED_AFTER],
  ] as const;
  for (const [title, items] of sets) {
    for (const own of [false, true]) {
      const scored = await scoreFilter(items, biography, useModel ? undefined : NO_MODEL, own);
      const head = `### ${title}, SELF_MEMORY_OWN_FACTS ${own ? 'on' : 'off (main)'}`;
      process.stdout.write(`${head}\n\n${tables(scored, useModel ? LEDGER_MODEL : null)}\n\n`);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error: unknown) => {
    process.stderr.write(`score-filter failed: ${String(error)}\n`);
    process.exit(1);
  });
}
