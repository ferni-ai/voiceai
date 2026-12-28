/**
 * Before Ferni keeps a voiceprint, the person reads their own statement aloud. It is never
 * interchangeable with the consent to clone a voice. Names are fictional.
 */
import { describe, expect, it } from 'vitest';
import {
  buildConsentStatement,
  type ConsentStatement,
  scoreConsentTranscript,
} from '../voice-consent.js';

const input = {
  subjectName: 'Rosa Quill',
  creatorName: null,
  spokenDate: 'December 26, 2026',
  random: () => 0,
};
const voiceprint = buildConsentStatement({ ...input, purpose: 'voiceprint' });
const clone = buildConsentStatement(input);
const verified = (statement: ConsentStatement, heard: string): boolean =>
  scoreConsentTranscript(statement, heard).verified;

describe('the voiceprint consent statement', () => {
  it('is the approved wording, word for word', () => {
    expect(voiceprint.text).toBe(
      'My name is Rosa Quill. I agree that Ferni may keep a record of how my voice sounds, ' +
        'to tell my voice from other voices. I can withdraw this consent at any time. ' +
        'Today is December 26, 2026. My check words are apple, bridge, candle.'
    );
  });

  it('verifies when read in full, also the way speech to text writes it', () => {
    expect(verified(voiceprint, voiceprint.text)).toBe(true);
    const heard =
      'um my name is rosa quill i agree that fernie may keep a record of how my voice sounds to ' +
      'tell my voice from other voices i can withdraw this consent at anytime today is ' +
      'the 26th of december 2026 my check words are apple bridge candle';
    expect(verified(voiceprint, heard)).toBe(true);
  });

  it.each([
    ['no agreement', 'I agree that Ferni may', 'Ferni may'],
    ['a refusal', 'I agree', "I don't agree"],
    ['a changed purpose', 'to tell my voice from other voices', 'for anything it likes'],
    ['a condition added', 'other voices.', 'other voices but only today.'],
    ['another name', 'Rosa Quill', 'Rosa Quilt'],
    ['a replayed check word', 'candle', 'desert'],
  ])('refuses a reading with %s', (_what, from, to) => {
    const heard = voiceprint.text.replace(from, to);
    expect(heard).not.toBe(voiceprint.text);
    expect(verified(voiceprint, heard)).toBe(false);
  });

  it('is not consent to a clone, nor the other way round', () => {
    expect(clone.checkWords).toEqual(voiceprint.checkWords);
    expect(verified(clone, voiceprint.text)).toBe(false);
    expect(verified(voiceprint, clone.text)).toBe(false);
  });

  it('is only ever for your own voice', () => {
    expect(() =>
      buildConsentStatement({ ...input, creatorName: 'Maya Quill', purpose: 'voiceprint' })
    ).toThrow(RangeError);
    expect(verified({ ...voiceprint, creatorName: 'Maya Quill' }, voiceprint.text)).toBe(false);
  });

  it('refuses a stored statement with a purpose it does not know', () => {
    const stored = { ...clone, purpose: 'anything' } as unknown as ConsentStatement;
    expect(verified(stored, clone.text)).toBe(false);
    expect(verified(stored, voiceprint.text)).toBe(false);
  });

  it('leaves the purpose out of a clone statement, as stored ones have always been', () => {
    expect('purpose' in clone).toBe(false);
  });
});
