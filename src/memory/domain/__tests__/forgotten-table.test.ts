/**
 * The shared forget matcher (domain/forgotten.ts) gives exactly the answers the
 * copies it replaced gave on main: every cell of a fictional corpus, captured
 * from origin/main before the move (fixtures/forgotten-main-table.json), for
 * isForgotten, isForgottenPassage, forgetTokens, storedTopic and factText, and
 * the old exports are the same functions.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  factText,
  forgetTokens,
  isForgotten,
  isForgottenPassage,
  storedTopic,
} from '../forgotten.js';
import * as sessionRecall from '../../recall/session-recall.js';
import * as episodes from '../../recall/episodes.js';
import * as forget from '../../recall/forget.js';

const table = JSON.parse(
  readFileSync(new URL('./fixtures/forgotten-main-table.json', import.meta.url), 'utf8')
) as {
  capturedFrom: string;
  texts: string[];
  topics: string[];
  topicSets: string[][];
  isForgotten: string[];
  isForgottenPassage: string[];
  forgetTokens: string[][];
  storedTopic: string[];
  factTextDocs: Record<string, unknown>[];
  factText: string[];
};

const grid = (f: (text: string, topics: string[]) => boolean) =>
  table.texts.map((t) => table.topicSets.map((s) => (f(t, s) ? '1' : '0')).join(''));

describe('the forget matcher matches main, cell for cell', () => {
  it('was captured from main over a corpus with both answers in it', () => {
    expect(table.capturedFrom).toMatch(/^origin\/main [0-9a-f]{10}$/);
    const ones = (rows: string[]) => rows.join('').split('1').length - 1;
    expect(ones(table.isForgotten)).toBeGreaterThan(50);
    expect(ones(table.isForgottenPassage)).toBeGreaterThan(ones(table.isForgotten));
    // Cells only the passage rule's distinctive word (5+ letters, or 4+ digits) decides.
    const at = (rows: string[], text: string, topic: string) =>
      rows[table.texts.indexOf(text)]![table.topicSets.findIndex((s) => s.join() === topic)];
    for (const [text, topic] of [
      ['felix broke his arm', 'Felix party'],
      ['Piano recital on Sunday', 'piano lessons'],
      ['Filed the 2024 return late', '2024 taxes'],
    ]) {
      expect([
        at(table.isForgotten, text, topic),
        at(table.isForgottenPassage, text, topic),
      ]).toEqual(['0', '1']);
    }
  });

  type Changed = Array<[text: string, topic: string, now: '0' | '1']>;
  // Words count in any script since #6231: a name in Cyrillic or Arabic had no words before.
  const anyScript: Changed = [
    ['Тимур приезжает в субботу', 'Тимур', '1'],
    ['مريم تزور الأسبوع القادم', 'مريم', '1'],
  ];

  /** The captured answers with the cells changed on purpose since; each must really differ. */
  function withChanges(captured: string[], changed: Changed): string[] {
    const rows = captured.map((row) => row.split(''));
    for (const [text, topic, now] of changed) {
      const i = table.texts.indexOf(text);
      const j = table.topicSets.findIndex((s) => s.join() === topic);
      expect(rows[i]![j]).not.toBe(now);
      rows[i]![j] = now;
    }
    return rows.map((row) => row.join(''));
  }

  it('isForgotten, with the cells changed on purpose since the capture', () => {
    expect(grid(isForgotten)).toEqual(withChanges(table.isForgotten, anyScript));
  });

  it('isForgottenPassage, with the cells changed on purpose since the capture', () => {
    // A "number" topic hides a passage holding a phone number (forgotten-numbers.test.ts).
    const number: Changed = [["it's uh 435 555 0188 call him", 'brother number', '1']];
    expect(grid(isForgottenPassage)).toEqual(
      withChanges(table.isForgottenPassage, [...number, ...anyScript])
    );
  });

  it('forgetTokens and storedTopic, but for the four strings that had no words', () => {
    const all = [...table.texts, ...table.topics];
    expect(all).toHaveLength(table.forgetTokens.length);
    const now = new Map([
      ['Тимур приезжает в субботу', ['тимур', 'приезжает', 'субботу']],
      ['مريم تزور الأسبوع القادم', ['مريم', 'تزور', 'الاسبوع', 'القادم']],
      ['Тимур', ['тимур']],
      ['مريم', ['مريم']],
    ]);
    all.forEach((s, i) => {
      const words = now.get(s);
      if (words) expect([s, table.forgetTokens[i], table.storedTopic[i]]).toEqual([s, [], '']);
      expect([s, forgetTokens(s)]).toEqual([s, words ?? table.forgetTokens[i]]);
      expect([s, storedTopic(s)]).toEqual([
        s,
        s === 'Тимур приезжает в субботу'
          ? 'Тимур приезжает субботу'
          : words
            ? s
            : table.storedTopic[i],
      ]);
    });
  });

  it('factText', () => {
    expect(table.factTextDocs.map((d) => factText(d))).toEqual(table.factText);
  });

  it('keeps the old exports as the same functions', () => {
    expect(sessionRecall.isForgotten).toBe(isForgotten);
    expect(sessionRecall.forgetTokens).toBe(forgetTokens);
    expect(sessionRecall.storedTopic).toBe(storedTopic);
    expect(episodes.isForgottenPassage).toBe(isForgottenPassage);
    expect(forget.isForgotten).toBe(isForgotten);
    expect(forget.factText).toBe(factText);
  });
});
