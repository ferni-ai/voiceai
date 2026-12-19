/**
 * A voice is cloned only after its owner reads the consent statement aloud, check
 * words included. Names are fictional.
 */
import { describe, expect, it } from 'vitest';
import {
  buildConsentStatement,
  type ConsentStatement,
  scoreConsentTranscript,
} from '../voice-consent.js';
import { consentWords, holdsNotANameWord } from '../heard-words.js';

/** Steps through [0, 1) so each pick is predictable. */
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

const forMaya = buildConsentStatement({
  subjectName: 'Rosa Quill',
  creatorName: 'Maya Quill',
  spokenDate: 'November 1, 2026',
  random: seq(0, 0, 0),
});

describe('buildConsentStatement', () => {
  it('names the subject, who it is for, the date and three distinct check words', () => {
    expect(forMaya.text).toContain('My name is Rosa Quill.');
    expect(forMaya.text).toContain("for Maya Quill's private use");
    expect(forMaya.text).toContain('I can withdraw this consent at any time.');
    expect(forMaya.text).toContain('Today is November 1, 2026.');
    expect(forMaya.checkWords).toEqual(['apple', 'bridge', 'candle']);
    expect(forMaya.text.endsWith('My check words are apple, bridge, candle.')).toBe(true);
  });

  it('says "my own use" only when the caller says it is your own twin, not when names match', () => {
    const self = buildConsentStatement({
      subjectName: 'Rosa Quill',
      creatorName: null,
      spokenDate: 'November 1, 2026',
      random: seq(0.5),
    });
    expect(self.text).toContain('for my own use');
    expect(new Set(self.checkWords).size).toBe(3);
    const namesake = buildConsentStatement({
      subjectName: 'Rosa Quill',
      creatorName: 'ROSA QUILL',
      spokenDate: 'November 1, 2026',
      random: seq(0.5),
    });
    expect(namesake.text).toContain("for ROSA QUILL's private use");
  });

  it('refuses a random source outside [0, 1), so no check word is ever blank', () => {
    for (const bad of [1, 1.5, -0.1, Number.NaN]) {
      expect(() =>
        buildConsentStatement({
          subjectName: 'Rosa Quill',
          creatorName: null,
          spokenDate: 'today',
          random: () => bad,
        })
      ).toThrow(RangeError);
    }
  });

  it('draws different check words each time with real randomness', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const s = buildConsentStatement({ subjectName: 'A', creatorName: null, spokenDate: 'today' });
      s.checkWords.forEach((w) => seen.add(w));
      // The scorer refuses check words outside its pool, so a verbatim reading proves they're in it
      expect(scoreConsentTranscript(s, s.text).verified).toBe(true);
    }
    expect(seen.size).toBeGreaterThan(3);
  });
});

describe('scoreConsentTranscript', () => {
  const verifies = (statement: typeof forMaya, heard: string) =>
    scoreConsentTranscript(statement, heard).verified;

  it('verifies the statement read exactly', () => {
    expect(scoreConsentTranscript(forMaya, forMaya.text)).toEqual({
      verified: true,
      mismatch: null,
      missingCheckWords: [],
    });
  });

  it('verifies the statement read back the way speech to text writes it', () => {
    const heard =
      'my name is um rosa quill i agree that ferni may make an a i copy of my voice for maya quill’s ' +
      'private use i can withdraw this consent at anytime today is sunday november first twenty twenty six ' +
      'my check words are apple bridge candle';
    expect(verifies(forMaya, heard)).toBe(true);
  });

  it('verifies whatever form the date comes back in', () => {
    expect(verifies(forMaya, forMaya.text.replace('November 1, 2026', '11/1/2026'))).toBe(true);
    expect(
      verifies(forMaya, forMaya.text.replace('November 1, 2026', 'the first of November'))
    ).toBe(true);
  });

  it('verifies a name joined or split, and refuses one even a letter off', () => {
    expect(verifies(forMaya, forMaya.text.replace('Rosa Quill', 'Rosaquill'))).toBe(true);
    expect(verifies(forMaya, forMaya.text.replace('Rosa Quill', 'ROSA QUILL'))).toBe(true);
    // A near miss is read again: no tolerance a foreign "no" could slip through
    expect(verifies(forMaya, forMaya.text.replace('Rosa Quill', 'Rosa Quil'))).toBe(false);
    expect(verifies(forMaya, forMaya.text.replace('Rosa Quill', 'Rosa Quinn'))).toBe(false);
    expect(verifies(forMaya, forMaya.text.replace('Rosa Quill', 'Rosalind Quill'))).toBe(false);
    const minji = buildConsentStatement({
      subjectName: 'Kim Min-ji',
      creatorName: null,
      spokenDate: 'November 1, 2026',
      random: seq(0, 0, 0),
    });
    expect(verifies(minji, minji.text.replace('Min-ji', 'Minji'))).toBe(true);
    expect(verifies(minji, minji.text.replace('Min-ji', 'Min ji'))).toBe(true);
  });

  it('refuses when a check word is missing or misheard (an old recording or a replay)', () => {
    expect(scoreConsentTranscript(forMaya, forMaya.text.replace('candle', 'handle'))).toMatchObject(
      { verified: false, mismatch: 'the check words', missingCheckWords: ['candle'] }
    );
    expect(
      scoreConsentTranscript(forMaya, forMaya.text.replace('apple', 'pineapples'))
    ).toMatchObject({ verified: false, missingCheckWords: ['apple'] });
  });

  it('refuses the check words alone, or an empty reading', () => {
    expect(scoreConsentTranscript(forMaya, 'apple bridge candle')).toMatchObject({
      verified: false,
      mismatch: 'your name',
    });
    expect(verifies(forMaya, '')).toBe(false);
  });

  // The verifier's adversarial readings: each holds every check word, and none is consent
  it.each([
    ['a skipped "I agree"', (t: string) => t.replace('I agree that ', '')],
    ['the agreement skipped', (t: string) => t.replace(/I agree.*any time\. /, '')],
    ['"she agrees"', (t: string) => t.replace('I agree', 'She agrees')],
    ['"I do not agree"', (t: string) => t.replace('I agree', 'I do not agree')],
    ['"I don’t agree"', (t: string) => t.replace('I agree', 'I don’t agree')],
    ['"I never agree"', (t: string) => t.replace('I agree', 'I never agree')],
    ['"I can\'t withdraw"', (t: string) => t.replace('I can withdraw', "I can't withdraw")],
    ['"I cannot withdraw"', (t: string) => t.replace('I can withdraw', 'I cannot withdraw')],
    [
      'on behalf of someone',
      (t: string) => t.replace('My name is', 'On behalf of my mom, my name is'),
    ],
    ['a condition', (t: string) => t.replace('private use.', 'private use, unless she asks.')],
    ['"I take this back" after', (t: string) => `${t} I take this back.`],
    ['"I changed my mind" after', (t: string) => `${t} Actually, I changed my mind.`],
    ['a withdrawal in another language', (t: string) => `${t} Je retire mon consentement.`],
    ['"stop" in the middle', (t: string) => t.replace('Today is', 'Stop. Today is')],
    [
      'someone else may use it',
      (t: string) => t.replace('private use.', 'private use, and anyone else may use it.'),
    ],
    ['"just kidding" after', (t: string) => `${t} Just kidding.`],
    ['"No." after', (t: string) => `${t} No.`],
    ['"No." before', (t: string) => `No. ${t}`],
    ['words between the check words', (t: string) => t.replace('bridge,', 'bridge, not')],
    ['the sentences reordered', (t: string) => t.split('. ').reverse().join('. ')],
    ['word salad', (t: string) => consentWordsSorted(t)],
    [
      'subject and creator swapped',
      (t: string) => t.replace('Rosa', 'X').replace('Maya', 'Rosa').replace('X', 'Maya'),
    ],
    ["someone else's name", (t: string) => t.replace('Rosa Quill', 'Jane Doe')],
    [
      '"for my own use" when it is for Maya',
      (t: string) => t.replace("Maya Quill's private use", 'my own use'),
    ],
    [
      'a refusal hidden in the date',
      (t: string) => t.replace('November 1, 2026', 'November first, I do not agree'),
    ],
    [
      'a date that is a sentence',
      (t: string) => t.replace('November 1, 2026', 'the first of may and of the may of the may'),
    ],
    ['"uh-uh" after', (t: string) => `${t} Uh-uh.`],
    ['"mm-mm" after', (t: string) => `${t} Mm-mm.`],
    ['"hmm-mm" after', (t: string) => `${t} Hmm-mm.`],
    ['"hmm, mm" before the agreement', (t: string) => t.replace('I agree', 'Hmm, mm, I agree')],
    ['"uh-uh" before the agreement', (t: string) => t.replace('I agree', 'Uh-uh, I agree')],
    ['"no" inside the name', (t: string) => t.replace('Rosa Quill', 'Rosa, no, Quill')],
    ['"or" inside the name', (t: string) => t.replace('Rosa Quill', 'Rosa or Quill')],
    ['"no" before the name', (t: string) => t.replace("Maya Quill's", "no Maya Quill's")],
    ["a relative's name", (t: string) => t.replace('Rosa Quill', 'Mona Quill')],
    ['a statement word two letters off', (t: string) => t.replace('private use', 'pirate use')],
    ['a short statement word misheard', (t: string) => t.replace('withdraw this', 'withdraw his')],
    ['"what" for "that"', (t: string) => t.replace('agree that', 'agree what')],
    ['no date', (t: string) => t.replace(' November 1, 2026', '')],
  ])('refuses %s', (_label, change) => {
    const heard = change(forMaya.text);
    expect(heard).not.toBe(forMaya.text);
    expect(verifies(forMaya, heard)).toBe(false);
  });

  it('refuses "no" for a short name, and verifies a split name spelled exactly', () => {
    const forJo = buildConsentStatement({
      subjectName: 'Rosa Quill',
      creatorName: 'Jo',
      spokenDate: 'November 1, 2026',
      random: seq(0, 0, 0),
    });
    expect(verifies(forJo, forJo.text)).toBe(true);
    expect(verifies(forJo, forJo.text.replace("Jo's", 'no'))).toBe(false);
    // A short name word must be exact: "Don" is someone else, not a mishearing of "Dan"
    const forDan = buildConsentStatement({
      subjectName: 'Rosa Quill',
      creatorName: 'Dan',
      spokenDate: 'November 1, 2026',
      random: seq(0, 0, 0),
    });
    expect(verifies(forDan, forDan.text)).toBe(true);
    expect(verifies(forDan, forDan.text.replace("Dan's", "Don's"))).toBe(false);
    // Four letters are exact too: "Dina" is someone else, not a mishearing of "Dana"
    const forDana = buildConsentStatement({
      subjectName: 'Rosa Quill',
      creatorName: 'Dana',
      spokenDate: 'November 1, 2026',
      random: seq(0, 0, 0),
    });
    expect(verifies(forDana, forDana.text.replace("Dana's", "Dina's"))).toBe(false);
    const forNona = buildConsentStatement({
      subjectName: 'Rosa Quill',
      creatorName: 'Nona',
      spokenDate: 'November 1, 2026',
      random: seq(0, 0, 0),
    });
    expect(verifies(forNona, forNona.text.replace("Nona's", 'none'))).toBe(false);
    const forNadia = buildConsentStatement({
      subjectName: 'Rosa Quill',
      creatorName: 'Nadia',
      spokenDate: 'November 1, 2026',
      random: seq(0, 0, 0),
    });
    expect(verifies(forNadia, forNadia.text.replace("Nadia's", "Nadja's"))).toBe(false);
    expect(verifies(forNadia, forNadia.text.replace("Nadia's", 'nada'))).toBe(false);
    const obrien = buildConsentStatement({
      subjectName: "Sean O'Brien",
      creatorName: null,
      spokenDate: 'November 1, 2026',
      random: seq(0, 0, 0),
    });
    expect(verifies(obrien, obrien.text.replace("O'Brien", 'OBrien'))).toBe(true);
    expect(verifies(obrien, obrien.text.replace("O'Brien", 'O Brien'))).toBe(true);
    // A join or split must spell the name exactly, or an extra word could hide in it
    expect(verifies(forMaya, forMaya.text.replace('Rosa Quill', 'Rosaquil'))).toBe(false);
    expect(verifies(forMaya, forMaya.text.replace('Rosa Quill', 'Rosa a Quill'))).toBe(false);
  });

  it('verifies an ISO date and a hesitant "um um"', () => {
    expect(verifies(forMaya, forMaya.text.replace('November 1, 2026', '2026-11-01'))).toBe(true);
    expect(verifies(forMaya, forMaya.text.replace('I agree', 'Um, um, I agree'))).toBe(true);
  });

  it.each(['nay', 'naw', 'nix', 'nyet', 'nae', 'nuh'])(
    'refuses "%s" read in place of a name one letter away',
    (no) => {
      const statement = buildConsentStatement({
        subjectName: 'Rosa Quill',
        creatorName: `${no[0].toUpperCase()}${no.slice(1)}a`,
        spokenDate: 'November 1, 2026',
        random: seq(0, 0, 0),
      });
      expect(verifies(statement, statement.text)).toBe(true);
      expect(
        verifies(statement, statement.text.replace(/for \S+ private/, `for ${no} private`))
      ).toBe(false);
    }
  );

  it.each([
    ['Nahid', 'nahi'],
    ['Kaine', 'keine'],
    ['Khang', 'khong'],
    ['Nevaeh', 'nevah'],
    ['Nienke', 'niente'],
    ['Nikky', 'nikdy'],
    ['Notting', 'nothing'],
    ['Margaret', 'margret'],
  ])('refuses %s heard as "%s", a near miss that may mean no', (name, heard) => {
    const statement = buildConsentStatement({
      subjectName: 'Rosa Quill',
      creatorName: name,
      spokenDate: 'November 1, 2026',
      random: seq(0, 0, 0),
    });
    expect(verifies(statement, statement.text)).toBe(true);
    expect(verifies(statement, statement.text.replace(`${name}'s`, heard))).toBe(false);
  });

  it('verifies a name that ends in an initial before "I agree"', () => {
    const statement = buildConsentStatement({
      subjectName: 'Rosa A.',
      creatorName: null,
      spokenDate: 'November 1, 2026',
      random: seq(0, 0, 0),
    });
    expect(verifies(statement, statement.text)).toBe(true);
  });

  const statementFor = (subjectName: string, creatorName: string | null) =>
    buildConsentStatement({
      subjectName,
      creatorName,
      spokenDate: 'November 1, 2026',
      random: seq(0, 0, 0),
    });

  it.each([
    'I do not agree',
    'Rosa Quill and I agree',
    'No',
    'Not',
    'Nobody',
    'Agree',
    'Consent',
    'Withdraw',
    'No Min-ji',
    'Do Not',
    'Uh-uh',
  ])('refuses %s as the subject name: it says no or consents', (name) => {
    expect(() => statementFor(name, null)).toThrow(RangeError);
    expect(() => statementFor(name, 'Maya Quill')).toThrow(RangeError);
  });

  it.each(['everyone', 'anyone', 'someone', 'Everybody', 'you', 'I do not agree', 'Never'])(
    'refuses %s as the name of who it is for: it names nobody in particular or says no',
    (name) => {
      expect(() => statementFor('Rosa Quill', name)).toThrow(RangeError);
    }
  );

  it.each([
    'Rosa Quill',
    'Nona',
    'Noel',
    'Nat',
    'Ann-Marie',
    "O'Neil",
    'Ifeoma',
    'José',
    'I. M. Wu',
  ])('verifies %s, a name that only looks like a refusal or is plain', (name) => {
    for (const statement of [statementFor(name, null), statementFor('Rosa Quill', name)]) {
      expect(verifies(statement, statement.text)).toBe(true);
      expect(verifies(statement, `${statement.text} No.`)).toBe(false);
    }
  });

  it('builds a name holding a filler, which can never verify (fails closed)', () => {
    const erLing = statementFor('Er Ling', null);
    expect(verifies(erLing, erLing.text)).toBe(false);
  });

  it('refuses a name split or joined by two words, even spelled exactly', () => {
    const joined = statementFor('Rosaquill', null);
    expect(verifies(joined, joined.text.replace('Rosaquill', 'Rosa qu ill'))).toBe(false);
    const split = statementFor('Mary Ann Lee', null);
    expect(verifies(split, split.text.replace('Mary Ann Lee', 'Maryannlee'))).toBe(false);
    expect(verifies(split, split.text.replace('Mary Ann Lee', 'Maryann Lee'))).toBe(true);
  });

  it.each([
    'until I say stop',
    'November 1 unless she asks',
    'today, and I do not agree',
    'November 1 for everyone',
    'Halloween',
    'one two three four five six seven eight nine ten eleven',
    '',
  ])('refuses %j as the date: only date words, numbers and "today"', (spokenDate) => {
    expect(() =>
      buildConsentStatement({ subjectName: 'Rosa Quill', creatorName: null, spokenDate })
    ).toThrow(RangeError);
  });

  it.each([
    'November 1, 2026',
    'today',
    '2026-11-01',
    '11/1/2026',
    'Sunday, the first of November',
  ])('verifies %j as the date', (spokenDate) => {
    const statement = buildConsentStatement({
      subjectName: 'Rosa Quill',
      creatorName: null,
      spokenDate,
      random: seq(0, 0, 0),
    });
    expect(verifies(statement, statement.text)).toBe(true);
  });

  it.each([
    'Some One',
    'Every One',
    'Any-one',
    "Every'one",
    'E. Veryone',
    'Maya Some One',
    "No'body",
    'Ag Ree',
    'With-draw',
    "Do N't",
  ])("refuses %s: a refusal or open scope split, hyphenated or apostrophe'd", (name) => {
    expect(() => statementFor(name, null)).toThrow(RangeError);
    expect(() => statementFor('Rosa Quill', name)).toThrow(RangeError);
  });

  it('refuses names that are sentences, and verifies real names', () => {
    const build = (subjectName: string) => () =>
      buildConsentStatement({ subjectName, creatorName: 'Maya Quill', spokenDate: 'today' });
    expect(build('Alex. I do not agree')).toThrow(RangeError);
    expect(build('Louis 14')).toThrow(RangeError);
    expect(build('one two three four five six seven eight nine ten eleven')).toThrow(RangeError);
    for (const real of [
      "Rosa O'Neill-Quill",
      'प्रिया शर्मा',
      'கார்த்திக்',
      'José Müller',
      'J. Smith',
      'Martin Luther King Jr.',
      'Mary–Jane',
      'Mehr\u200cnoush',
      'María de los Ángeles García de la Cruz',
    ]) {
      expect(build(real)).not.toThrow();
      const statement = buildConsentStatement({
        subjectName: real,
        creatorName: null,
        spokenDate: 'today',
        random: seq(0, 0, 0),
      });
      expect(verifies(statement, statement.text)).toBe(true);
    }
  });
});

describe('scoreConsentTranscript on a statement it did not build', () => {
  /** The statement with its parts swapped, and its text rewritten to say them. */
  const tampered = (change: Partial<ConsentStatement>): ConsentStatement => {
    const statement = { ...forMaya, ...change };
    const text = forMaya.text
      .replace('apple, bridge, candle', statement.checkWords.join(', '))
      .replace('Rosa Quill', statement.subjectName)
      .replace('Maya Quill', statement.creatorName ?? '')
      .replace('November 1, 2026', statement.spokenDate);
    return { ...statement, text };
  };

  it('verifies a stored statement with three distinct check words, read in full', () => {
    const stored = tampered({ checkWords: ['zebra', 'quilt', 'tiger'] });
    expect(stored.text).toContain('My check words are zebra, quilt, tiger.');
    expect(scoreConsentTranscript(stored, stored.text).verified).toBe(true);
  });

  it.each([
    ['no check words', []],
    ['blank check words', ['', '', '']],
    ['one check word', ['apple']],
    ['two check words', ['apple', 'bridge']],
    ['four check words', ['apple', 'bridge', 'candle', 'desert']],
    ['the same word three times', ['apple', 'apple', 'apple']],
    ['a repeated word', ['apple', 'bridge', 'apple']],
    ['"no no no"', ['no', 'no', 'no']],
    ['a word outside the list', ['apple', 'bridge', 'handle']],
    ['a check word in capitals', ['Apple', 'bridge', 'candle']],
  ])('refuses a statement with %s, even read word for word', (_label, checkWords) => {
    const stored = tampered({ checkWords });
    expect(scoreConsentTranscript(stored, stored.text)).toMatchObject({
      verified: false,
      mismatch: 'a statement without fresh check words',
    });
  });

  it.each([
    ['a subject name that says no', { subjectName: 'I do not agree' }],
    ['an open-scope creator', { creatorName: 'everyone' }],
    ['a creator name that is a sentence', { creatorName: 'Maya. I take it back' }],
  ])('refuses a statement with %s, even read word for word', (_label, change) => {
    const stored = tampered(change);
    expect(scoreConsentTranscript(stored, stored.text)).toMatchObject({
      verified: false,
      mismatch: 'a statement whose names are not names',
    });
  });

  it('refuses a stored statement with missing or mistyped parts, without throwing', () => {
    for (const change of [
      { checkWords: undefined },
      { checkWords: 'apple bridge candle' },
      { checkWords: [1, 2, 3] },
      { subjectName: undefined },
      { creatorName: undefined },
      { spokenDate: undefined },
    ]) {
      const stored = { ...forMaya, ...change } as unknown as ConsentStatement;
      expect(scoreConsentTranscript(stored, forMaya.text).verified).toBe(false);
    }
  });

  const build = (subjectName: string, creatorName: string | null) =>
    buildConsentStatement({ subjectName, creatorName, spokenDate: 'today', random: seq(0, 0, 0) });

  it('refuses a 10,000-character name in well under 50 ms, built or stored', () => {
    const huge = 'Rosa'.repeat(2500);
    const started = performance.now();
    expect(() => build(huge, null)).toThrow(RangeError);
    expect(() => build('Rosa Quill', `${'a-'.repeat(4999)}a`)).toThrow(RangeError);
    expect(scoreConsentTranscript(tampered({ subjectName: huge }), forMaya.text).verified).toBe(
      false
    );
    expect(performance.now() - started).toBeLessThan(50);
  });

  it('caps a name at 100 characters and 40 words heard, before any word check', () => {
    expect(() => build('X'.repeat(100), null)).not.toThrow();
    expect(() => build('X'.repeat(101), null)).toThrow(RangeError);
    expect(() => build(`${'a-'.repeat(39)}a`, null)).not.toThrow();
    expect(() => build(`${'a-'.repeat(40)}a`, null)).toThrow(RangeError);
  });

  it('checks a name of thousands of heard words in linear time, to the last word', () => {
    const started = performance.now();
    expect(holdsNotANameWord([`${'a-'.repeat(3000)}a`])).toBe(false);
    expect(holdsNotANameWord([`${'a-'.repeat(3000)}some-one`])).toBe(true);
    expect(performance.now() - started).toBeLessThan(50);
  });

  it.each(['not today', 'until I say stop', 'Halloween'])(
    'refuses a statement whose date is %j, even read word for word',
    (spokenDate) => {
      const stored = tampered({ spokenDate });
      expect(scoreConsentTranscript(stored, stored.text)).toMatchObject({
        verified: false,
        mismatch: 'a statement whose date is not a date',
      });
    }
  );
});

/** Every word of the text, sorted: all the words, none of the order. */
function consentWordsSorted(text: string): string {
  return text.split(/\s+/).sort().join(' ');
}

describe('consentWords', () => {
  it('lowercases, keeps whole words and numbers, drops possessive s', () => {
    expect(consentWords("Maya's voice, November 1, 2026.")).toEqual([
      'maya',
      'voice',
      'november',
      '1',
      '2026',
    ]);
    expect(consentWords("O'Neil's voice, O’Brien’s")).toEqual(["o'neil", 'voice', "o'brien"]);
  });
});
