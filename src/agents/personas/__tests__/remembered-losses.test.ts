import { describe, expect, it } from 'vitest';

import { noteRememberedLosses, rememberedLossesOf } from '../remembered-losses.js';

describe('remembered losses (CONNECTION_NUDGE)', () => {
  it('is unknown until the call notes its snapshot, then lists comfort people', () => {
    expect(rememberedLossesOf('call-a')).toBeUndefined();
    expect(rememberedLossesOf(undefined)).toBeUndefined();
    noteRememberedLosses('call-a', {
      facts: [
        { entity: 'Mom', key: 'health', value: 'she died in March', confidence: 0.9 },
        { entity: 'Sister', key: 'news', value: 'got engaged', confidence: 0.9 },
      ],
      followUps: [],
    });
    const losses = rememberedLossesOf('call-a');
    expect(losses?.has('mom')).toBe(true);
    expect(losses?.has('mother')).toBe(true);
    expect(losses?.has('sister')).toBe(false);
  });

  it('keeps no losses for a call with no id', () => {
    noteRememberedLosses(undefined, { facts: [], followUps: [] });
    expect(rememberedLossesOf(undefined)).toBeUndefined();
  });
});
