/**
 * The "contains" checks run before the TTS strippers on every spoken reply. Their pattern lists
 * are /g (the strippers need it for replace), and `.test` on a /g pattern resumes from the last
 * match, so the same text came back true, false, true. These rows hold every call to one answer.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../memory/rust-accelerator.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../memory/rust-accelerator.js')>()),
  isGuidanceStrippingAvailable: () => false,
}));

const utils = await import('../text-sanitization.js');
const stream = await import('../../agents/shared/sanitizer/streams/transform-stream.js');
const leakage = await import('../../agents/shared/sanitizer/detectors/leakage-detector.js');
const { isGuidanceStrippingAvailable } = await import('../../memory/rust-accelerator.js');

const GUIDANCE = '<guidance>be kind</guidance> hello';
const INSTRUCTION = '[NOTE: be warm] hello there';
const PLAIN = 'hello there, how was the walk this morning?';
const LONG = (s: string) => `${'x'.repeat(200)} ${s}`;

describe('guidance contains: the same answer on every call', () => {
  it('runs the stream check on its JS path in this file', () => {
    expect(isGuidanceStrippingAvailable()).toBe(false);
  });

  it('utils: three calls on one guidance input are all true', () => {
    expect([1, 2, 3].map(() => utils.containsGuidanceBlocks(GUIDANCE))).toEqual([true, true, true]);
  });

  it('stream: three calls on one guidance input are all true', () => {
    expect([1, 2, 3].map(() => stream.containsGuidanceBlocks(GUIDANCE))).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('stream, utils, stream, utils on one guidance input are all true', () => {
    const calls = [stream, utils, stream, utils].map((m) => m.containsGuidanceBlocks(GUIDANCE));
    expect(calls).toEqual([true, true, true, true]);
  });

  it('the same interleaved calls on a plain input are all false', () => {
    const calls = [stream, utils, stream, utils].map((m) => m.containsGuidanceBlocks(PLAIN));
    expect(calls).toEqual([false, false, false, false]);
  });

  it('a shorter guidance input after a long one is still found, on both', () => {
    for (const m of [utils, stream]) {
      expect(m.containsGuidanceBlocks(LONG(GUIDANCE))).toBe(true);
      expect(m.containsGuidanceBlocks(GUIDANCE)).toBe(true);
    }
  });
});

describe('instruction contains: the same answer on every call', () => {
  for (const [name, contains] of [
    ['utils', utils.containsInstructionBlocks],
    ['leakage detector', leakage.containsInstructionBlocks],
  ] as const) {
    it(`${name}: three calls true, a shorter input after a long one true, plain false`, () => {
      expect([1, 2, 3].map(() => contains(INSTRUCTION))).toEqual([true, true, true]);
      expect([contains(LONG(INSTRUCTION)), contains(INSTRUCTION)]).toEqual([true, true]);
      expect([1, 2].map(() => contains(PLAIN))).toEqual([false, false]);
    });
  }
});

describe('matchesAnyPattern', () => {
  it('answers alike on every call and leaves a /g pattern at lastIndex 0', () => {
    const p = /<x>[\s\S]*?<\/x>/g;
    expect([1, 2, 3].map(() => utils.matchesAnyPattern([p], 'a <x>b</x> c'))).toEqual([
      true,
      true,
      true,
    ]);
    expect(p.lastIndex).toBe(0);
    expect(utils.matchesAnyPattern([p], 'nothing here')).toBe(false);
  });
});
