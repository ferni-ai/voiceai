// identity/speech-habits.json is each teammate's own one or two spoken habits, with how often each
// is fine per 1,000 of their words. The shared repetition tracker reads it to tell a habit from a
// tic, so it has to agree with identity/voice.md (what the prompt says) and stay distinct.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const BUNDLES = join(__dirname, '..', 'bundles');
const TEAM = [
  'ferni',
  'maya-santos',
  'peter-john',
  'alex-chen',
  'jordan-taylor',
  'nayan-patel',
  'john-bogle',
  'joel-dickson',
];
const KINDS = ['filler', 'hedge', 'tag', 'laugh'];
const MOODS = ['calm', 'warm', 'low'];
// Stock phrases every persona reached for (the shared layer's problem): never a signature habit.
const STOCK = ['honestly', 'i mean', 'you know', 'like', 'totally', 'absolutely'];

interface Marker {
  text: string;
  kind: string;
  perThousandWords: Record<string, number>;
}

const habitsOf = (id: string): Marker[] =>
  (
    JSON.parse(readFileSync(join(BUNDLES, id, 'identity', 'speech-habits.json'), 'utf8')) as {
      markers: Marker[];
    }
  ).markers;
const voiceOf = (id: string): string =>
  readFileSync(join(BUNDLES, id, 'identity', 'voice.md'), 'utf8').toLowerCase();
const wholeWord = (text: string, phrase: string): boolean =>
  new RegExp(`(?<![\\p{L}'])${phrase.toLowerCase()}(?![\\p{L}'])`, 'u').test(text);

describe('speech-habits.json', () => {
  it.each(TEAM)('%s has at most two well-formed habits, quieter when the caller is low', (id) => {
    const markers = habitsOf(id);
    expect(markers.length).toBeLessThanOrEqual(2);
    for (const m of markers) {
      expect(KINDS).toContain(m.kind);
      expect(m.text.split(/\s+/).length).toBeLessThanOrEqual(3);
      expect(Object.keys(m.perThousandWords).sort()).toEqual([...MOODS].sort());
      for (const rate of Object.values(m.perThousandWords)) {
        expect(rate).toBeGreaterThanOrEqual(0);
        expect(rate).toBeLessThanOrEqual(8);
      }
      expect(m.perThousandWords.low).toBeLessThanOrEqual(m.perThousandWords.calm);
    }
  });

  it.each(TEAM)('%s: every habit is one voice.md describes', (id) => {
    const voice = voiceOf(id);
    for (const m of habitsOf(id)) {
      const described =
        m.kind === 'laugh'
          ? /\blaugh|\bjoke/.test(voice)
          : m.kind === 'hedge'
            ? wholeWord(voice, m.text) || /\bqualif/.test(voice)
            : wholeWord(voice, m.text);
      expect(described, `${id}: "${m.text}" (${m.kind})`).toBe(true);
    }
  });

  it('no habit is a shared stock phrase', () => {
    const used = TEAM.flatMap((id) => habitsOf(id).map((m) => m.text.toLowerCase()));
    expect(used.filter((t) => STOCK.includes(t))).toEqual([]);
  });

  it('no two teammates share a word habit (laughs aside)', () => {
    const words = TEAM.flatMap((id) =>
      habitsOf(id)
        .filter((m) => m.kind !== 'laugh')
        .map((m) => m.text.toLowerCase())
    );
    expect(new Set(words).size).toBe(words.length);
  });
});
