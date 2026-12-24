/**
 * The caller card as prompt lines (spec §5.4.3): the header and closing lines verbatim, Home
 * under the header, the guards in code, a 1,200-character cap that drops whole lines.
 * Fictional eval user Riley Test of Maplewood.
 */
import { describe, expect, it } from 'vitest';
import { renderCallerCard } from '../render.js';
import type { CallerCard } from '../types.js';

const MAX_CARD_CHARS = 1200;
const HEADER = 'What you know about them (private; never read it out):';
const CLOSING =
  'Use this like a friend would. Do not raise any of it unless they do or your hello already did.';

function card(place: string | null, cantHave: string[] = []): CallerCard {
  return {
    v: 1,
    userId: 'riley-test',
    builtAt: '2026-10-31T12:00:00.000Z',
    home: place === null ? null : { value: { place, source: 'preferences' }, loadedMs: 12 },
    cantHave: cantHave.length > 0 ? { value: cantHave, loadedMs: 12 } : null,
    people: null,
    recentCalls: null,
    comingUp: null,
    budgetHit: false,
  };
}

describe('renderCallerCard', () => {
  it('renders Home between the header and closing lines, verbatim', () => {
    expect(renderCallerCard(card('Maplewood'), { forgottenTopics: [] })).toBe(
      `${HEADER}\n- Home: Maplewood.\n${CLOSING}`
    );
  });

  it('a forgotten-topics read that missed the budget (null) still renders Home', () => {
    expect(renderCallerCard(card('Maplewood'), { forgottenTopics: null })).toContain(
      '- Home: Maplewood.'
    );
  });

  it('a forgotten home drops the line, and an empty card renders nothing', () => {
    expect(renderCallerCard(card('Maplewood'), { forgottenTopics: ['Maplewood'] })).toBe('');
    expect(renderCallerCard(card(null), { forgottenTopics: [] })).toBe('');
  });

  it.each([['where I live'], ['my home'], ['home']])(
    'a forget worded as %s drops the Home line, as recall matches a fact',
    (topic) => {
      expect(renderCallerCard(card('Maplewood'), { forgottenTopics: [topic] })).toBe('');
      expect(renderCallerCard(card('Maplewood'), { forgottenTopics: ['Lakeview'] })).toContain(
        '- Home: Maplewood.'
      );
    }
  );

  it('guards the line in code: contact data, a sensitive word, markup', () => {
    expect(renderCallerCard(card('Maplewood 555\u20130142'), { forgottenTopics: [] })).toBe('');
    expect(renderCallerCard(card('Maplewood Hospital'), { forgottenTopics: [] })).toBe('');
    expect(renderCallerCard(card('# Maplewood \u{1F3E1}'), { forgottenTopics: [] })).toContain(
      '- Home: Maplewood.'
    );
  });

  it(`never exceeds ${MAX_CARD_CHARS} characters: an over-long section drops whole`, () => {
    const out = renderCallerCard(card('Maple'.repeat(300)), { forgottenTopics: [] });
    expect(out).toBe('');
    expect(renderCallerCard(card('Maplewood'), { forgottenTopics: [] }).length).toBeLessThanOrEqual(
      MAX_CARD_CHARS
    );
  });
});

describe("renderCallerCard: what they can't have", () => {
  const cashews = 'allergic to cashews';
  const render = (limits: string[], forgottenTopics: string[] | null = []) =>
    renderCallerCard(card('Maplewood', limits), { forgottenTopics });

  it('comes first, says how to use it, and survives the sensitive-word guard', () => {
    const lines = render([cashews, 'Milo: hospital-level nut allergy']).split('\n');
    expect(lines[0]).toBe(HEADER);
    expect(lines[1]).toBe(
      "- Can't have: allergic to cashews; Milo: hospital-level nut allergy. Keep food, drink, medicine and plans you suggest clear of this, and if they ask what they can't have, tell them."
    );
    expect(lines[2]).toBe('- Home: Maplewood.');
  });

  it.each([['cashews'], ['my allergies'], ["what I can't eat"]])(
    'a forget worded as %s drops it and keeps Home',
    (topic) => {
      const out = render([cashews], [topic]);
      expect(out).not.toContain("Can't have");
      expect(out).toContain('- Home: Maplewood.');
    }
  );

  it('a forgotten one goes alone', () => {
    expect(render([cashews, 'vegetarian'], ['cashews'])).toContain("- Can't have: vegetarian.");
  });

  it('forgotten topics that could not be read drop it: it may be one of them', () => {
    expect(render([cashews], null)).not.toContain('cashews');
    expect(render([cashews], null)).toContain('- Home: Maplewood.');
  });

  it('long ones are cut at a word, so six of them never cost the whole line', () => {
    const long = `allergic to cashews, ${'which came on after a school trip '.repeat(40)}`;
    const out = render(Array.from({ length: 6 }, (_, i) => `Person${i}: ${long}`));
    expect(out.length).toBeLessThanOrEqual(MAX_CARD_CHARS);
    for (let i = 0; i < 6; i++) expect(out).toContain(`Person${i}: allergic to cashews`);
    expect(out).toContain('- Home: Maplewood.');
    expect(out).not.toMatch(/\bscho[;.]/);
  });

  it('contact data never gets in', () => {
    expect(render(['allergic to nuts, call 555-0142'])).not.toContain('555');
  });
});
