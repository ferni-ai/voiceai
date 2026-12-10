/**
 * The indicator lists were /g and only ever .test()ed. A repeated reading of the same words
 * started past the earlier match, and within one utterance the core check re-tested the climax
 * list right after the climax check had moved it, so it never saw the climax.
 */
import { describe, expect, it } from 'vitest';

import { NarrativeArcTracker } from '../narrative-arc.js';

const read = (text: string) =>
  new NarrativeArcTracker().analyzeUtterance({ text, turn: 1, emotionalIntensity: 0.9 });

describe('narrative arc indicators: the same answer on every reading', () => {
  it('two buildup phrases read as building to a point three times', () => {
    const text = 'The thing is, and then it all fell apart.';
    expect([1, 2, 3].map(() => read(text).structure)).toEqual([
      'building_to_point',
      'building_to_point',
      'building_to_point',
    ]);
  });

  it('one climax phrase at high intensity is approaching and the core, three times', () => {
    const text = "and that's when everything changed for us";
    expect([1, 2, 3].map(() => [read(text).climaxApproaching, read(text).hasReachedCore])).toEqual([
      [true, true],
      [true, true],
      [true, true],
    ]);
  });

  it('a digression phrase reads as digressing three times', () => {
    expect([1, 2, 3].map(() => read('Anyway, the dog needed a walk.').structure)).toEqual([
      'digressing',
      'digressing',
      'digressing',
    ]);
  });
});

/**
 * One case per list for its last phrase group, read three times. Climax and digression count
 * from one hit, so their input matches only that group. Buildup, circular and exploratory need
 * two hits, so each input adds one phrase from an earlier group of the same list.
 */
describe('narrative arc indicators: the last phrase group of each list on every reading', () => {
  const three = (text: string) => [1, 2, 3].map(() => read(text).structure);

  it('buildup: "getting to" with "and then" is building to a point three times', () => {
    expect(three('And then we were getting to the hard part.')).toEqual([
      'building_to_point',
      'building_to_point',
      'building_to_point',
    ]);
  });

  it('climax: "the real reason" alone is approaching and the core three times', () => {
    const text = 'The real reason is the commute.';
    expect(
      [1, 2, 3].map(() => {
        const r = read(text);
        return [r.climaxApproaching, r.hasReachedCore];
      })
    ).toEqual([
      [true, true],
      [true, true],
      [true, true],
    ]);
  });

  it('digression: "sorry, tangent" alone reads as digressing three times', () => {
    expect(three('Sorry, tangent, the dog needed a walk.')).toEqual([
      'digressing',
      'digressing',
      'digressing',
    ]);
  });

  it('circular: "I can\'t stop thinking about" with "like I said" is circular three times', () => {
    expect(three("Like I said, I can't stop thinking about the move.")).toEqual([
      'circular',
      'circular',
      'circular',
    ]);
  });

  it('exploratory: "it\'s interesting" with "I wonder" is exploratory three times', () => {
    expect(three("I wonder why. It's interesting.")).toEqual([
      'exploratory',
      'exploratory',
      'exploratory',
    ]);
  });
});
