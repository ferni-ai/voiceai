import { afterEach, describe, expect, it, vi } from 'vitest';
import { HANDOFF_BANTER, getHandoffBanter } from '../banter.js';

const ON = { HANDOFF_NO_STOCK_PRAISE: 'on' };
const STOCK =
  /\b(wonderful|great|amazing|brilliant|perfect for this)[.!]$|you'll (like|love) (him|her)[.!]$/i;

/** Every handoff line, with what getHandoffBanter says for it off and on (Math.random pinned to its index). */
function everyLine(): { off: string | null; on: string | null }[] {
  const out: { off: string | null; on: string | null }[] = [];
  for (const [from, targets] of Object.entries(HANDOFF_BANTER)) {
    for (const [to, options] of Object.entries(targets)) {
      options.forEach((_, i) => {
        vi.spyOn(Math, 'random').mockReturnValue((i + 0.5) / options.length);
        out.push({ off: getHandoffBanter(from, to, {}), on: getHandoffBanter(from, to, ON) });
      });
    }
  }
  return out;
}

describe('HANDOFF_NO_STOCK_PRAISE', () => {
  afterEach(() => vi.restoreAllMocks());

  it('off, every line is as written', () => {
    const written = Object.values(HANDOFF_BANTER).flatMap((t) => Object.values(t).flat());
    expect(everyLine().map((l) => l.off)).toEqual(written);
  });

  it('on, no line ends in praise any teammate could get', () => {
    for (const { on } of everyLine()) expect(on).not.toMatch(STOCK);
  });

  it('on, only a closing tag goes: the rest of the line is kept', () => {
    for (const { off, on } of everyLine()) expect(off?.startsWith(on ?? '\u0000')).toBe(true);
  });

  it('drops "He\'s wonderful." and keeps praise that says something', () => {
    const lines = everyLine();
    const stock = lines.find((l) => l.off?.endsWith("He's wonderful."));
    expect(stock?.on).toBe(stock?.off?.replace(/\s*<break[^>]*\/>\s*He's wonderful\.$/, ''));
    const specific = lines.filter((l) =>
      /wonderful with habits|so grounded|got vision/.test(l.off ?? '')
    );
    expect(specific.length).toBeGreaterThan(0);
    for (const l of specific) expect(l.on).toBe(l.off);
  });
});
