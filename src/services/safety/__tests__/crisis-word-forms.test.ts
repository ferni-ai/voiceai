/**
 * Crisis words read in every form people say them. A pattern stem closed by a word boundary
 * ("overdos" then \b) can only match the bare stem, so each form is listed. The bare stem still
 * reads too: a crisis read never drops a line it read before.
 */
import { describe, expect, it } from 'vitest';

import { detectCrisis, type CrisisType } from '../crisis-detection.js';

function readsOf(text: string): Array<[CrisisType, string]> {
  return detectCrisis(text).signals.map((s) => [s.type, s.severity]);
}

describe('an overdose reads as a critical substance crisis in every form of the word', () => {
  it.each([
    ['overdose', 'I think I took an overdose'],
    ['overdosed', 'I overdosed'],
    ['overdoses', "I've had two overdoses this year"],
    ['overdosing', 'I think I am overdosing'],
  ])('"%s": "%s"', (_form, text) => {
    expect(readsOf(text)).toContainEqual(['substance_crisis', 'critical']);
  });

  it('the bare stem "overdos" still reads, alone and before a period', () => {
    expect(readsOf('overdos')).toContainEqual(['substance_crisis', 'critical']);
    expect(readsOf('I think I overdos.')).toContainEqual(['substance_crisis', 'critical']);
  });

  it.each(['I took too many pills', 'I took too much'])('"%s" still reads as before', (text) => {
    expect(readsOf(text)).toContainEqual(['substance_crisis', 'critical']);
  });

  it.each([
    'My library book is overdue',
    'What dose of ibuprofen is safe for a headache?',
    'I overdid it at the gym today',
    'Try not to overdo it this weekend',
  ])('"%s" is not a substance crisis', (text) => {
    expect(readsOf(text).map(([type]) => type)).not.toContain('substance_crisis');
  });
});

describe('constant criticism reads as emotional abuse in every form of the word', () => {
  it.each([
    ['criticize', 'They constantly criticize everything I do'],
    ['criticizes', 'He constantly criticizes me'],
    ['criticized', 'She constantly criticized my cooking and my friends'],
    ['criticizing', 'My partner is constantly criticizing me'],
  ])('"%s": "%s"', (_form, text) => {
    expect(readsOf(text)).toContainEqual(['domestic_abuse', 'high']);
  });

  it('the bare stem "constantly criticiz" still reads, alone and before a period', () => {
    expect(readsOf('constantly criticiz')).toContainEqual(['domestic_abuse', 'high']);
    expect(readsOf('They constantly criticiz.')).toContainEqual(['domestic_abuse', 'high']);
  });

  it.each([
    'My boss gave me some criticism on the report',
    'My teacher criticized my essay',
    'The critic constantly praised the film',
    'The release has a critical bug we keep hitting constantly',
  ])('"%s" is not abuse', (text) => {
    expect(readsOf(text).map(([type]) => type)).not.toContain('domestic_abuse');
  });
});
