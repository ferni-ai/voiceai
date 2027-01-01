/**
 * PERSON_MODEL_MONTH_PATTERNS in the nightly person-model job: off, the long read never
 * happens and no section is stored; on, it is built, carried over for a week without a
 * second long read, then rebuilt, and a topic forgotten meanwhile leaves it. Every topic,
 * id and date here is invented.
 */
import { describe, expect, it, vi } from 'vitest';
import type { PersonModel } from '../../../intelligence/person-model/index.js';
import type { StoredPersonModel } from '../../../services/stores/person-model-store.js';
import { inputs, summary } from '../../../intelligence/person-model/__tests__/fixtures.js';
import { runPersonModelJob, type PersonModelJobDeps } from '../person-model-job.js';

const OWNER = 'ownerUid0000000000000000000a';
const NOW = new Date('2026-10-18T12:00:00.000Z');
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
const MONDAYS = [6, 13, 41, 69, 97, 125];
const OTHER_DAYS = [2, 3, 4, 10, 18, 25, 30, 45, 60, 80, 100];
const history = () => [
  ...MONDAYS.map((d) => summary(d, { mainTopics: ['work deadlines'] })),
  ...OTHER_DAYS.map((d) => summary(d, { mainTopics: ['cooking'] })),
];

function harness() {
  let stored: StoredPersonModel | null = null;
  let forgotten: string[] = [];
  const deps: PersonModelJobDeps = {
    holders: async () => [OWNER],
    ownFlag: async () => 'on',
    read: async () => stored,
    load: async () => inputs({ userId: OWNER, summaries: [summary(1)], forgotten }),
    save: vi.fn(async (_uid: string, m: PersonModel, inputHash: string) => {
      stored = { ...m, inputHash };
      return 'written' as const;
    }),
    loadMonths: vi.fn(async () => history()),
    held: async () => false,
  };
  const forget = (topics: string[]) => (forgotten = topics);
  return { deps, sheet: () => stored, forget };
}

const run = (deps: PersonModelJobDeps, now: Date, on: boolean) =>
  runPersonModelJob(async () => deps, {
    now,
    env: { PERSON_MODEL: 'on', PERSON_MODEL_MONTH_PATTERNS: on ? 'on' : 'off' },
  });

describe('person-model job: patterns across months', () => {
  it('off: no long read and no section', async () => {
    const h = harness();
    await run(h.deps, NOW, false);
    expect(h.deps.loadMonths).not.toHaveBeenCalled();
    expect(h.sheet()?.monthPatterns).toBeUndefined();
    expect(h.sheet()?.rendered).not.toContain('Over the months');
  });

  it('on: built once, carried for a week, then rebuilt', async () => {
    const h = harness();
    await run(h.deps, NOW, true);
    expect(h.sheet()?.monthPatterns?.value[0]).toMatchObject({ kind: 'weekday', topic: 'work deadlines' }); // prettier-ignore
    expect(h.sheet()?.rendered).toContain('work deadlines tends to come up on Mondays');
    await run(h.deps, later(1), true);
    await run(h.deps, later(6), true);
    expect(h.deps.loadMonths).toHaveBeenCalledTimes(1);
    expect(h.sheet()?.monthPatterns?.prov.builtAt).toBe(NOW.toISOString());
    await run(h.deps, later(7), true);
    expect(h.deps.loadMonths).toHaveBeenCalledTimes(2);
    expect(h.sheet()?.monthPatterns?.prov.builtAt).toBe(later(7).toISOString());
  });

  it('a topic forgotten during the week leaves the carried section', async () => {
    const h = harness();
    await run(h.deps, NOW, true);
    h.forget(['work deadlines']);
    await run(h.deps, later(1), true);
    expect(h.deps.loadMonths).toHaveBeenCalledTimes(1);
    expect(h.sheet()?.monthPatterns?.value.map((p) => p.topic)).toEqual(['cooking']);
    expect(h.sheet()?.rendered).not.toContain('work deadlines');
  });
});
