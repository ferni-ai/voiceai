/**
 * The census for #4648: the checked-in inventory is the script's output, and every builder
 * that renders a time fact (ORACLE_KINDS) has oracle rows, or a reviewed reason it renders no
 * fact. Builders of the other kinds wait on pending.json for their own oracle PRs; that list
 * may only shrink. Any new builder, of any kind, without rows fails here.
 */
import { globSync, readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

import { INVENTORY_PATH, inventory, ORACLE_KINDS, render, type Builder } from '../inventory.ts';

/** Builders the keyword scan flags that render no fact, each with what it does instead. */
const NO_FACT: Record<string, string> = {
  startCallSheet: 'its day count only drops a stale call sheet; no count is rendered',
  buildReferralPromptInjection:
    'days since the last prompt throttle it and name a log reason; no count is rendered',
  quickSetupVoiceHumanization: 'the hour tunes voice parameters; no time is rendered',
  onlyPhoneSafeTools:
    'it matched tool names (getUpcomingMovies, getWeather); it filters tools and renders no fact',
};

/** Every `describe('<label>: <name>'` in the oracle row files. */
function described(label: string): Set<string> {
  const names = new Set<string>();
  for (const file of globSync('src/**/__tests__/**/*.oracle.test.ts')) {
    for (const m of readFileSync(file, 'utf8').matchAll(
      new RegExp(`describe\\('${label}: (\\w+)'`, 'g')
    )) {
      names.add(m[1]);
    }
  }
  return names;
}

const key = (b: Builder): string => `${b.file}#${b.name}`;
const isTime = (b: Builder): boolean => b.kinds.some((k) => ORACLE_KINDS.includes(k));

/** Builders of an oracle kind with no oracle row or no unknown-omitted row, and not exempt. */
function uncovered(list: Builder[], oracle: Set<string>, omitted: Set<string>): string[] {
  return list
    .filter((b) => isTime(b) && !(b.name in NO_FACT))
    .filter((b) => !oracle.has(b.name) || !omitted.has(b.name))
    .map((b) => `${b.file}#${b.name}`);
}

/** Builders of the other kinds still waiting for oracle rows. Remove entries; never add. */
const PENDING: string[] = JSON.parse(readFileSync('scripts/context-facts/pending.json', 'utf8'));
/** The list's length when it was written. Lower it as entries go; never raise it. */
const PENDING_MAX = 58;

/** Builders with no rows, no reviewed reason and no place on the pending list. */
function unlisted(all: Builder[], pending: string[]): string[] {
  const oracle = described('oracle');
  const omitted = described('unknown omitted');
  const covered = (b: Builder): boolean =>
    (oracle.has(b.name) && omitted.has(b.name)) || b.name in NO_FACT;
  return all.filter((b) => !covered(b) && !pending.includes(key(b))).map(key);
}

const list = inventory();

describe('context-fact inventory (#4648)', () => {
  it('the checked-in inventory is the script output (node --experimental-strip-types scripts/context-facts/inventory.ts --write)', () => {
    expect(readFileSync(INVENTORY_PATH, 'utf8')).toBe(render(list));
  });

  it('every builder of a time fact has an oracle row and an unknown-omitted row', () => {
    expect(uncovered(list, described('oracle'), described('unknown omitted'))).toEqual([]);
  });

  it('a new time builder without rows fails, and so does one with only its oracle row', () => {
    const added: Builder = {
      name: 'newClockLine',
      file: 'src/new.ts',
      kinds: ['time-of-day'],
      sources: ['clock'],
    };
    const oracle = described('oracle');
    const omitted = described('unknown omitted');
    expect(uncovered([...list, added], oracle, omitted)).toEqual(['src/new.ts#newClockLine']);
    oracle.add('newClockLine');
    expect(uncovered([...list, added], oracle, omitted)).toEqual(['src/new.ts#newClockLine']);
  });

  it('every other builder has rows or waits on the pending list, and a new one fails', () => {
    expect(unlisted(list, PENDING)).toEqual([]);
    const added: Builder = {
      name: 'newMemoryLine',
      file: 'src/new.ts',
      kinds: ['memory'],
      sources: [],
    };
    expect(unlisted([...list, added], PENDING)).toEqual(['src/new.ts#newMemoryLine']);
  });

  it('the pending list only shrinks: no time builders, no covered or gone entries, no growth', () => {
    expect(PENDING.length).toBeLessThanOrEqual(PENDING_MAX);
    expect(new Set(PENDING).size).toBe(PENDING.length);
    const byKey = new Map(list.map((b) => [key(b), b]));
    const oracle = described('oracle');
    for (const entry of PENDING) {
      const b = byKey.get(entry);
      expect(b, `${entry} is no longer in the inventory: remove it`).toBeDefined();
      if (!b) continue;
      expect(isTime(b), `${entry} renders a time fact: it needs rows now`).toBe(false);
      expect(oracle.has(b.name), `${entry} has oracle rows: remove it`).toBe(false);
    }
  });

  it('each no-fact reason names a builder still in the inventory, of a time kind', () => {
    for (const name of Object.keys(NO_FACT)) {
      const b = list.find((x) => x.name === name);
      expect(
        b?.kinds.some((k) => ORACLE_KINDS.includes(k)),
        name
      ).toBe(true);
    }
  });

  it('finds the clock builders and leaves crisis builders out', () => {
    const names = list.map((b) => b.name);
    expect(names).toEqual(
      expect.arrayContaining(['timeContext', 'localClockContext', 'worldNowNote'])
    );
    expect(list.filter((b) => /crisis/i.test(`${b.file} ${b.name}`))).toEqual([]);
    expect(list.find((b) => b.name === 'timeContext')).toMatchObject({
      file: 'src/agents/shared/time-context.ts',
      kinds: expect.arrayContaining(['time-of-day', 'date']),
      sources: expect.arrayContaining(['clock', 'caller zone']),
    });
  });
});
