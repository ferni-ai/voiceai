/**
 * Voice pace → personality, as Ferni's personality integration uses it
 * (fromVoicePaceData → getPacePersonalityAdjustment). Ferni reads the shared
 * module; it used to read a copy that a shared change never reached (#4900).
 */

import { describe, expect, it } from 'vitest';

import {
  fromVoicePaceData,
  getPacePersonalityAdjustment,
} from '../../../shared/voice-pace-personality.js';

describe('voice-pace-personality for Ferni', () => {
  it('a slow speaker gets detailed expressions, longer pauses and a 40-word cap', () => {
    const adj = getPacePersonalityAdjustment(fromVoicePaceData(90));
    expect(adj).toMatchObject({
      expressionLength: 'detailed',
      pauseMultiplier: 1.5,
      preferredTiming: 'after_pause',
      maxExpressionWords: 40,
    });
  });

  it('with no pace reading, the defaults hold', () => {
    const adj = getPacePersonalityAdjustment(fromVoicePaceData());
    expect(adj).toMatchObject({
      expressionLength: 'normal',
      pauseMultiplier: 1,
      maxExpressionWords: 25,
    });
  });
});
