/**
 * Both guidance strippers (the non-streaming one in utils/text-sanitization.ts and the stream
 * transform's JS path) strip the same blocks, from the one exported GUIDANCE_BLOCK_PATTERNS
 * list (#4899). Before, each kept its own copy, so a pattern added to one left the other
 * path speaking guidance text aloud.
 */
import { describe, expect, it, vi } from 'vitest';

// Force the stream transform onto its JS path, which reads GUIDANCE_BLOCK_PATTERNS; the
// native stripper is a separate implementation this list doesn't feed.
vi.mock('../../memory/rust-accelerator.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../memory/rust-accelerator.js')>()),
  isGuidanceStrippingAvailable: () => false,
}));

const { GUIDANCE_BLOCK_PATTERNS, stripGuidanceBlocks: stripNonStreaming } =
  await import('../text-sanitization.js');
const { stripGuidanceBlocks: stripStreaming } =
  await import('../../agents/shared/sanitizer/streams/transform-stream.js');

/** One guidance block or prompt-text line per pattern; fictional text. */
const SAMPLES = [
  '<guidance>keep it light</guidance>',
  '<internal>they sound tired</internal>',
  '<system>persona notes</system>',
  '[guidance]slow down[/guidance]',
  '[internal]a note[/internal]',
  '[system]a note[/system]',
  '--- guidance ---\nbe brief\n--- end guidance ---',
  'CONTEXT (read but do NOT include this): they like jazz. Just speak naturally.',
  'YOUR TASK: say hi warmly. Just speak naturally.',
  'CRITICAL: Output ONLY your spoken response, nothing else. Just speak naturally.',
  'CONTEXT (read but do NOT include in your response): they like jazz',
  'YOUR TASK: ask about their day',
  'CRITICAL: Output ONLY words',
  'No meta-commentary, please',
  'Just speak naturally.',
  'Be curious, not concerned.',
  'Check in gently (they went quiet).',
  'Speaking to them now: ',
];

const SPOKEN = 'Hello there.';
const PATHS = [
  ['non-streaming', stripNonStreaming],
  ['streaming', stripStreaming],
] as const;

describe('one guidance pattern list for both strippers', () => {
  it('every exported pattern has a sample here, so a new pattern gets rows on both paths', () => {
    const unsampled = GUIDANCE_BLOCK_PATTERNS.filter(
      (p) => !SAMPLES.some((s) => new RegExp(p.source, p.flags.replace('g', '')).test(s))
    ).map(String);
    expect(unsampled).toEqual([]);
  });

  describe.each(PATHS)('the %s path', (_name, strip) => {
    it.each(SAMPLES)('strips %j and keeps the spoken line', (sample) => {
      expect(strip(`${sample}\n${SPOKEN}`)).toBe(SPOKEN);
    });
  });

  it.each(SAMPLES)('both paths give the same output for %j', (sample) => {
    const input = `Before.\n${sample}\n${SPOKEN}`;
    expect(stripStreaming(input)).toBe(stripNonStreaming(input));
  });
});
