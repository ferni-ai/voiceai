import { describe, expect, it } from 'vitest';
import { HANDOFF_BANTER, getHandoffBanter, withoutStockPraise } from '../banter.js';

const ON = { HANDOFF_NO_STOCK_PRAISE: 'on' };
const STOCK =
  /\b(wonderful|great|amazing|brilliant|perfect for this)\.$|you'll (like|love) (him|her)\.$/i;

describe('HANDOFF_NO_STOCK_PRAISE', () => {
  it('drops the praise any teammate could get', () => {
    expect(withoutStockPraise("I'll bring in Nayan. <break time='400ms'/> He's wonderful.")).toBe(
      "I'll bring in Nayan."
    );
    expect(
      withoutStockPraise("Let me get Ferni for you! <break time='300ms'/> He's amazing.")
    ).toBe('Let me get Ferni for you!');
    expect(withoutStockPraise("Let me get Maya. <break time='300ms'/> You'll love her.")).toBe(
      'Let me get Maya.'
    );
  });

  it('keeps praise that says something about the teammate', () => {
    for (const line of [
      "Let me get Maya for you. <break time='300ms'/> She's wonderful with habits.",
      "Let me get Nayan for you. <break time='400ms'/> He's so grounded.",
      "Let me get Jordan for you. <break time='300ms'/> She's got vision.",
    ]) {
      expect(withoutStockPraise(line)).toBe(line);
    }
  });

  it('on, no handoff line ends in stock praise', () => {
    for (const [from, targets] of Object.entries(HANDOFF_BANTER)) {
      for (const [to, lines] of Object.entries(targets)) {
        for (let i = 0; i < lines.length * 4; i++) {
          expect(getHandoffBanter(from, to, ON)).not.toMatch(STOCK);
        }
      }
    }
  });

  it('off, the lines are as written', () => {
    const all = new Set(Object.values(HANDOFF_BANTER['nayan-patel'] ?? {}).flat());
    for (let i = 0; i < 20; i++)
      expect(all.has(getHandoffBanter('nayan-patel', 'ferni', {}) ?? '')).toBe(true);
  });
});
