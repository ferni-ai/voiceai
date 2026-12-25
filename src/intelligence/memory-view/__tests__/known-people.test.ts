/**
 * KNOWN_PEOPLE_ONLY: People lists people. Things go under your life now, named, and so do
 * stand-ins ("Them", "unknown item"), which the caller can still forget; details read as
 * words. Fixtures are fictional.
 */
import { describe, expect, it, vi } from 'vitest';
import { buildKnownView, loadKnownView, type KnownFact, type KnownStore } from '../known.js';
import type { TemporalFact } from '../../world-model/temporal/types.js';
import { namedDetail, placeOfSubject, readableDetail } from '../known-people.js';

const NOW = new Date('2026-03-04T15:00:00.000Z');
const fact = (id: string, subject: string, detail: string): KnownFact => ({ id, subject, detail });

/** Made-up facts: two people, three things, two stand-ins. */
const facts = [
  fact('f1', 'Canoe', 'color: green'),
  fact('f2', 'kites', 'attribute: flies them at the lake'),
  fact('f3', 'Them', 'status: bringing the tent'),
  fact('f4', 'unknown item', 'other: left on the porch'),
  fact('f5', 'Lanternbox', 'usage: plans garden beds'),
  fact('f6', 'Odessa', 'job: beekeeper'),
  fact('f7', 'Cousin', 'status: learning the oboe'),
];
const parts = {
  facts,
  world: [],
  mind: null,
  pondering: null,
  summaryDays: new Map<string, string>(),
  forgotten: [] as string[],
};
const kinds = new Map([
  ['canoe', 'thing'],
  ['lanternbox', 'organization'],
  ['odessa', 'person'],
]);

describe('KNOWN_PEOPLE_ONLY', () => {
  it('lists only people under People, as words', () => {
    const view = buildKnownView({ ...parts, kinds }, NOW, false);
    expect(view.people.map((p) => [p.about, p.text])).toEqual([
      ['Odessa', 'Job: beekeeper'],
      ['Cousin', 'Learning the oboe'],
    ]);
  });

  it('files things and stand-ins under your life now, named', () => {
    const view = buildKnownView({ ...parts, kinds }, NOW, false);
    expect(view.lifeNow.map((i) => i.text)).toEqual([
      'Canoe, color: green',
      'Kites: flies them at the lake',
      'Them: bringing the tent',
      'Unknown item: left on the porch',
      'Lanternbox, usage: plans garden beds',
    ]);
    // Recall can still use a stand-in fact, so its row and id stay: forget reaches it by both
    const shown = [...view.people, ...view.lifeNow];
    expect(shown.map((i) => i.id).sort()).toEqual(facts.map((f) => f.id));
    expect(shown.every((i) => i.kind === 'fact')).toBe(true);
  });

  it("words the caller's own facts, still filing a liking under preferences", () => {
    const own = [
      fact('o1', 'you', 'favorite_seat: by the window'),
      fact('o2', 'you', 'status: learning the oboe'),
    ];
    const view = buildKnownView({ ...parts, facts: own, kinds }, NOW, false);
    expect(view.preferences.map((i) => i.text)).toEqual(['Favorite seat: by the window']);
    expect(view.lifeNow.map((i) => i.text)).toEqual(['Learning the oboe']);
  });

  it('keeps someone the world model says is a person under People', () => {
    const world = [
      {
        id: 'w1',
        subject: 'the oboe teacher',
        subjectKind: 'person',
        attribute: 'status',
        value: 'away until spring',
        observedAt: '2026-03-01T10:00:00.000Z',
        validTo: null,
      } as TemporalFact,
    ];
    const view = buildKnownView({ ...parts, facts: [], world, kinds }, NOW, false);
    expect(view.people.map((p) => [p.about, p.text])).toEqual([
      ['the oboe teacher', 'Away until spring'],
    ]);
  });

  it('without kinds (flag off) files every other subject under People, as before', () => {
    const view = buildKnownView(parts, NOW, false);
    expect(view.people).toHaveLength(7);
    expect(view.people[0]?.text).toBe('color: green');
  });

  it('reads entity kinds only with the flag on, and still filters when they fail', async () => {
    const entityKinds = vi.fn(async () => {
      throw new Error('firestore down');
    });
    const store: KnownStore = {
      facts: async () => facts,
      worldFacts: async () => [],
      mindModel: async () => null,
      pondering: async () => null,
      summaryDays: async () => new Map(),
      forgotten: async () => [],
      entityKinds,
    };
    const off = await loadKnownView('u-1', store, { now: NOW, env: { MEMORY_VIEW: 'on' } });
    expect(entityKinds).not.toHaveBeenCalled();
    expect(off.people).toHaveLength(7);
    const env = { MEMORY_VIEW: 'on', KNOWN_PEOPLE_ONLY: 'on' };
    const on = await loadKnownView('u-1', store, { now: NOW, env });
    expect(entityKinds).toHaveBeenCalledWith('u-1');
    // Names alone: capitalised Canoe and Lanternbox read as names, the rest go
    expect(on.people.map((p) => p.about)).toEqual(['Canoe', 'Lanternbox', 'Odessa', 'Cousin']);
  });
});

describe('KNOWN_PEOPLE_ONLY through loadKnownView', () => {
  const storeWith = (entityKinds: KnownStore['entityKinds']): KnownStore => ({
    facts: async () => facts,
    worldFacts: async () => [],
    mindModel: async () => null,
    pondering: async () => null,
    summaryDays: async () => new Map(),
    forgotten: async () => [],
    entityKinds,
  });

  it('files by the stored types when they can be read', async () => {
    const env = { MEMORY_VIEW: 'on', KNOWN_PEOPLE_ONLY: 'on' };
    const view = await loadKnownView(
      'u-1',
      storeWith(async () => kinds),
      { now: NOW, env }
    );
    expect(view.people.map((p) => p.about)).toEqual(['Odessa', 'Cousin']);
    expect(view.lifeNow).toHaveLength(5);
  });
});

describe('placeOfSubject', () => {
  it('takes relations first, then the stored type, then capitalised names', () => {
    expect(placeOfSubject('kites', new Map())).toBe('thing');
    expect(placeOfSubject('my brother', new Map())).toBe('person');
    expect(placeOfSubject('my brother', new Map([['my brother', 'concept']]))).toBe('person');
    expect(placeOfSubject('Odessa', new Map())).toBe('person');
    expect(placeOfSubject('Odessa', new Map([['odessa', 'place']]))).toBe('thing');
    expect(placeOfSubject('Unknown person', new Map())).toBe('thing');
    expect(placeOfSubject('Them', new Map(), true)).toBe('thing');
  });
});

describe('readableDetail', () => {
  it('drops empty keys and keys the value repeats', () => {
    expect(readableDetail('status: learning the oboe')).toBe('Learning the oboe');
    expect(readableDetail('favorite soup: leek')).toBe('Favorite soup: leek');
    expect(readableDetail('hobby: hobby is origami')).toBe('Hobby is origami');
    expect(readableDetail('likes origami')).toBe('Likes origami');
  });
});

describe('namedDetail', () => {
  it("starts with a capital and keeps the value's own capitals", () => {
    expect(namedDetail('canoe', 'status: Ravenna Lake trip')).toBe('Canoe: Ravenna Lake trip');
    expect(namedDetail('canoe', 'color: green')).toBe('Canoe, color: green');
    expect(namedDetail('canoe', 'leaks a little')).toBe('Canoe: leaks a little');
  });
});
