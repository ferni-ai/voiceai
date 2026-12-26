/** "Forget that" works for a name or topic in any script. Made-up names. */
import { describe, expect, it } from 'vitest';
import { forgetTokens, isForgotten, isForgottenPassage, storedTopic } from '../forgotten.js';
import { aboutForgotten } from '../../recall/forget-every-reader.js';

describe('a topic in any script', () => {
  it.each([
    ['Ольга', 'Ольга: city Riga'],
    ['ольга смит', 'Ольга Смит works nights'],
    ['Алексей', 'Алексеи called'],
    ['Łukasz', 'Łukasz moved to Oslo'],
    ['Lukasz', 'Łukasz moved to Oslo'],
    ['ŁUKASZ', 'Lunch with Lukasz'],
    ['Søren', 'Soren likes tea'],
    ['李明', '李明: city Taipei'],
    ['李明', '昨天李明来了'],
    ['李明', '李 明 came by'],
    ['李', '李: neighbour'],
    ['さくら', 'さくらちゃんと話した'],
    ['민준', '민준이가 전화했어'],
    ['สมชาย', 'คุณสมชายมาแล้ว'],
    ['रेखा', 'रेखा: job nurse'],
    ['محمد', 'مُحَمَّد called'],
    ['Γιώργος', 'Γιωργος rang'],
    ["李明's wedding", 'the wedding of 李明'],
  ])('forgetting "%s" covers "%s"', (topic, memory) => {
    const stored = storedTopic(topic);
    expect(isForgotten(memory, [stored])).toBe(true);
    expect(aboutForgotten(memory, [stored])).toBe(true);
    expect(isForgottenPassage(memory, [stored])).toBe(true);
  });

  it.each([
    ['Ольга', 'Анна: city Riga'],
    ['Ольга Smith', 'Анна Smith called'],
    ['李明', '王芳: city Taipei'],
    ['李明', '李 and 王 called'],
    ['रेखा', 'राखी called'], // the vowel signs tell the names apart
    ['राम', 'रमा called'],
    ['が', 'か'],
    ["李明's wedding", '李明: city Taipei'],
  ])('forgetting "%s" leaves "%s"', (topic, memory) => {
    const stored = storedTopic(topic);
    expect(isForgotten(memory, [stored])).toBe(false);
    expect(aboutForgotten(memory, [stored])).toBe(false);
  });

  it.each([
    ['महाराष्ट्र यात्रा', 'महाराष्ट्र में बारिश'],
    ['スカイツリー 旅行', '昨日スカイツリーに行った'],
  ])('a passage with one distinctive word of "%s" goes', (topic, passage) => {
    expect(isForgotten(passage, [topic])).toBe(false);
    expect(isForgottenPassage(passage, [topic])).toBe(true);
  });

  it('is stored as it was said, trimmed of what is not a word', () => {
    expect(['forget Ольга Smith', '«Łukasz»,', 'रेखा!', '李明。'].map(storedTopic)).toEqual([
      'Ольга Smith',
      'Łukasz',
      'रेखा',
      '李明',
    ]);
  });

  it('a name beside another script keeps both its words', () => {
    expect(forgetTokens('李明Smith')).toEqual(['李明', 'smith']);
    expect(isForgotten('李明Smith called', ['Smith'])).toBe(true);
  });
});
