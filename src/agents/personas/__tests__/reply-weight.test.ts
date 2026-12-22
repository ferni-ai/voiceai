/**
 * LIGHT_REPLY_WEIGHT: the model-shaped reminder asks for a friend's weight (reply-weight.ts), and is
 * unchanged with the flag off.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lightFitLine } from '../reply-weight.js';
import { turnShapeFor } from '../turn-shape.js';

const HEAVY = 'with the feeling it deserves';
const LIGHT = 'under-reacts far more often than they gush';
const said = 'my sister just got engaged, we found out at dinner';

describe('lightFitLine', () => {
  it('is undefined with the flag off', () => {
    expect(lightFitLine(false, {})).toBeUndefined();
  });

  it('carries its own length line only when no learned length says it', () => {
    const on = { LIGHT_REPLY_WEIGHT: 'on' };
    expect(lightFitLine(false, on)).toContain('a few words to a sentence');
    expect(lightFitLine(true, on)).not.toContain('a few words to a sentence');
    expect(lightFitLine(true, on)).toContain('One idea per reply.');
  });
});

describe('turnShapeFor with LIGHT_REPLY_WEIGHT', () => {
  afterEach(() => vi.unstubAllEnvs());
  const reminder = (): string => turnShapeFor(said, () => 0.99, 'model').reminder;

  it('swaps the heavy fit line for the light one when on', () => {
    vi.stubEnv('LIGHT_REPLY_WEIGHT', 'on');
    const text = reminder();
    expect(text).toContain(LIGHT);
    expect(text).not.toContain(HEAVY);
    expect(text).not.toContain('a sentence or two');
  });

  it('keeps the heavy fit line when off', () => {
    vi.stubEnv('LIGHT_REPLY_WEIGHT', 'off');
    const text = reminder();
    expect(text).toContain(HEAVY);
    expect(text).not.toContain(LIGHT);
  });
});
