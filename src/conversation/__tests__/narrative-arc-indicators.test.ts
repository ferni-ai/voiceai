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
