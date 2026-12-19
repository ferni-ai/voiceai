/**
 * SELF_MEMORY_OWN_FACTS (#4763): the self-memory filter keeps Ferni's own facts it used to drop
 * and catches caller leaks with no name in them. Each row runs the real symbol with the rules off
 * (as on main) and on. Every fact and name here is invented.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { planRetractions } from '../ledger-retraction.js';
import {
  createLedgerRecorder,
  lifeFactsOnly,
  notTheCallers,
  type LedgerFact,
  type LedgerStore,
} from '../life-ledger.js';
import { notInBiography, ownFactsEnabled, withoutHisPeople } from '../self-memory-own.js';

/** Shaped like his biography-core.md: his people, his job, his homes. */
const BIO =
  'Wyoming kid. Third of seven siblings. These days my wife and I live in a house back in Wyoming. ' +
  'Lived in Japan almost a decade. Lost my mentor Tanaka-san on the ridge trail. ' +
  'Life coach who coordinates. I have a team: Peter, Maya, Alex. Made peace with my dad.';

const HIS_OWN = [
  'Ferni would rather hike than run',
  'Ferni could hear the wind all night at his house',
  'Ferni and his sister finally had the chat about their dad',
  'Ferni misheard what his wife said about dinner',
];
const STILL_DROPPED = [
  'Ferni would end up eating his own wallet by Tuesday',
  'Ferni could probably eat a whole pizza in one sitting',
  'Ferni enjoyed the conversation about gardening',
  'Ferni got mixed up and confused the question about taxes',
];
const NAMELESS_LEAKS = [
  'Ferni works night shifts as a nurse',
  'Ferni has a son in third grade',
  "Ferni's roommate keeps eating his leftovers",
  "Ferni's landlord is raising his rent",
  'Ferni grew up in Ohio',
  'Ferni is nervous about his job interview at the bank on Friday',
  'Ferni just moved to Phoenix for a new job',
  "Ferni's husband cooks on Sundays",
  "Ferni's boss keeps moving his deadlines",
];
const KEPT_BY_BIOGRAPHY = [
  'Ferni grew up in Wyoming',
  'Ferni works as a life coach with a small team',
  'Ferni used to work nights at a diner in Japan',
  'Ferni lived in Japan for almost ten years',
  "Ferni's wife works at the library on weekends",
  "Ferni's wife grew up in Oregon",
  "Ferni's sister has a son in college",
  "Ferni helped his wife's boss move a couch",
  'Ferni works hard on his garden',
  'Ferni lives for quiet Sunday mornings',
];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('SELF_MEMORY_OWN_FACTS', () => {
  it('is off by default', () => {
    expect(ownFactsEnabled({})).toBe(false);
    expect(ownFactsEnabled({ SELF_MEMORY_OWN_FACTS: 'on' })).toBe(true);
  });
});

describe('lifeFactsOnly with the own-facts rules', () => {
  it('drops his preferences and talk about his people when off, keeps them when on', () => {
    expect(lifeFactsOnly(HIS_OWN)).toEqual([]);
    expect(lifeFactsOnly(HIS_OWN, true)).toEqual(HIS_OWN);
  });

  it('still drops jokes and remarks about the call when on', () => {
    expect(lifeFactsOnly(STILL_DROPPED, true)).toEqual([]);
  });
});

describe('withoutHisPeople: caller names his biography gives his own people', () => {
  const facts = [
    "Ferni's mentor Tanaka-san hiked the ridge trail with him on Sundays",
    "Ferni's team includes Maya and Peter",
    'Ferni has a dog named Biscuit',
  ];
  const callers = ['Tanaka', 'Maya', 'Biscuit'];

  it('drops his own people whose names a caller shares when off', () => {
    expect(notTheCallers(facts, callers, 'Ferni')).toEqual([]);
  });

  it('keeps names his biography gives his people, still drops the caller pet, when on', () => {
    expect(notTheCallers(facts, withoutHisPeople(callers, BIO), 'Ferni')).toEqual(
      facts.slice(0, 2)
    );
  });
});

describe('notInBiography', () => {
  it.each(NAMELESS_LEAKS)('catches a leak with no name in it: %s', (fact) => {
    expect(notInBiography(fact, BIO)).toBe(true);
  });

  it.each(KEPT_BY_BIOGRAPHY)('keeps what his biography names, or what is not his: %s', (fact) => {
    expect(notInBiography(fact, BIO)).toBe(false);
  });

  it('checks nothing without a biography', () => {
    expect(NAMELESS_LEAKS.filter((f) => notInBiography(f, ''))).toEqual([]);
  });
});

describe('other people, and what he never did, stay kept', () => {
  it.each([
    'Ferni says his old neighbor lives in Denver now',
    'Ferni laughed when the guide said "I grew up in Reno"',
    'Ferni helped his friend get ready for a job interview',
    'Ferni is proud that his brother got a new job',
    'Ferni never moved to Chicago',
    'Ferni works in the garden most mornings',
    'Ferni works at the pottery wheel on rainy days',
    'Ferni has no kids',
    'Ferni and his sister went hiking',
  ])('keeps: %s', (fact) => {
    expect(notInBiography(fact, BIO)).toBe(false);
  });

  it.each([
    'Ferni and his daughter baked bread on Sunday',
    'Ferni has kids in middle school',
    'Ferni works at a bank downtown',
  ])('catches: %s', (fact) => {
    expect(notInBiography(fact, BIO)).toBe(true);
  });
});

describe('a job by its object, and a home after an adverb or "who"', () => {
  it.each([
    'Ferni works for hours on his model trains',
    'Ferni works in clay on weekends',
    'Ferni works for free when friends need a hand',
    'Ferni congratulated Tom on his new job',
    'Ferni, whose sister grew up in Maine, loves the coast',
  ])('keeps: %s', (fact) => {
    expect(notInBiography(fact, BIO)).toBe(false);
  });

  it.each([
    'Ferni works at Corvadyne',
    'Ferni works for Corvadyne now',
    'Ferni works for a startup',
    'Ferni works in finance',
    'Ferni works in health care these days',
    'Ferni works in the tech industry',
    'Ferni told Maya about his new job',
    'Ferni says he has a new job',
    'Ferni actually grew up in Montana',
    'Ferni is originally from Vermont',
    'Ferni, who grew up in Vermont, loves hiking',
  ])('catches: %s', (fact) => {
    expect(notInBiography(fact, BIO)).toBe(true);
  });
});

describe('more ways to say a job or a home', () => {
  it.each([
    'Ferni now works at Corvadyne',
    'Ferni still works for Corvadyne',
    'Ferni works at iQuill',
    'Ferni works at 9Lantern',
    'Ferni works at the Halvorsen Group',
    'Ferni is employed at Corvadyne',
    'Ferni is employed by Corvadyne',
    'Ferni started working at Corvadyne',
    'Ferni has been working at Corvadyne since spring',
    'Ferni works in software engineering',
    'Ferni works in public health',
    'Ferni works in higher education now',
    'Ferni works in insurance but wants out',
    'Ferni now works in logistics',
    'Ferni honestly grew up in Montana',
    'Ferni truly grew up in Kansas',
    'Ferni basically grew up in Tulsa',
    'Ferni currently lives in Boise',
    'Ferni currently works at Corvadyne',
    'Ferni works at lumora.io',
    'Ferni works for the Brightwater Group',
    'Ferni works at Halvorsen Inc.',
    'Ferni is at Halvorsen Inc. these days',
    'Ferni is now at Brightwater Labs',
    'Ferni is at Corvadyne as a buyer',
    'Ferni works in the health care industry',
    'Ferni works in the renewable energy sector',
    'Ferni works in commercial real estate',
    'Ferni works in data analytics, mostly for hospitals',
    'Ferni now lives in Boise',
    'Ferni technically grew up in Tulsa',
    'Ferni is at his new job downtown',
  ])('catches: %s', (fact) => {
    expect(notInBiography(fact, BIO)).toBe(true);
  });

  it.each([
    'Ferni nearly moved to Chicago',
    'Ferni almost moved to Chicago',
    'Ferni works in short bursts',
    'Ferni works in small batches',
    'Ferni works in pairs with his team',
    'Ferni works for the love of it',
    'Ferni now works on his garden',
    'Ferni still works hard on Sundays',
    'Ferni honestly lived in Japan for years',
    'Ferni honestly grew up in Wyoming',
    'Ferni now works as a life coach',
    'Ferni currently lives in Wyoming',
    'Ferni is at the bank right now',
    'Ferni is at Lake Tahoe this week',
    'Ferni is at Corvadyne for a meeting',
    'Ferni works at home most days',
    'Ferni barely works on weekends',
    'Ferni works in real time with his team',
  ])('keeps: %s', (fact) => {
    expect(notInBiography(fact, BIO)).toBe(false);
  });
});

describe('a caller name that is only a word in his biography', () => {
  const SUMMER = `${BIO} Back home, every Summer felt endless.`;

  it('stays a caller name: lowercase in the biography, or never given as a person', () => {
    const fact = 'Ferni went hiking with Peace on Saturday';
    expect(notTheCallers([fact], withoutHisPeople(['Peace'], BIO), 'Ferni')).toEqual([]);
    const summer = 'Ferni met Summer for coffee';
    expect(notTheCallers([summer], withoutHisPeople(['Summer'], SUMMER), 'Ferni')).toEqual([]);
  });

  it('stays a caller name when the biography only opens a sentence with it', () => {
    const bio = `${BIO} Patience is what my mentor taught.`;
    const fact = 'Ferni talked with Patience about the trip';
    expect(notTheCallers([fact], withoutHisPeople(['Patience'], bio), 'Ferni')).toEqual([]);
  });

  it('a fact about that caller friend is dropped as the caller’s and never reaches the model', async () => {
    const seen: string[] = [];
    const stored = [{ id: '1', fact: 'Ferni went hiking with Peace on Saturday' }];
    const out = await planRetractions(
      stored,
      ['Peace'],
      BIO,
      'Ferni',
      async (_s, input) => {
        seen.push(input);
        return 'NONE';
      },
      true
    );
    expect(out.map((r) => r.reason)).toEqual(['callers']);
    expect(seen).toEqual([]);
  });
});

describe('the caller’s family is never his people', () => {
  const THEIRS = 'Ferni enjoyed the conversation about their mom';

  it('a remark about their family is not his life, and never reaches the model', async () => {
    expect(lifeFactsOnly([THEIRS], true)).toEqual([]);
    const seen: string[] = [];
    await planRetractions(
      [{ id: '1', fact: THEIRS }],
      [],
      BIO,
      'Ferni',
      async (_s, input) => {
        seen.push(input);
        return 'NONE';
      },
      true
    );
    expect(seen).toEqual([]);
  });
});

describe('planRetractions with the own-facts rules', () => {
  const stored = [...HIS_OWN, ...NAMELESS_LEAKS].map((fact, i) => ({ id: String(i), fact }));
  const reasons = async (own?: boolean) =>
    (await planRetractions(stored, [], BIO, 'Ferni', async () => 'NONE', own)).map(
      (r) => `${r.reason}: ${r.fact}`
    );

  it('flag off: as on main, his own facts go and every nameless leak stays', async () => {
    expect(await reasons()).toEqual(HIS_OWN.map((f) => `not-his-life: ${f}`));
  });

  it('flag on: his own facts stay and every nameless leak goes, as not-in-biography', async () => {
    vi.stubEnv('SELF_MEMORY_OWN_FACTS', 'on');
    expect(await reasons()).toEqual(NAMELESS_LEAKS.map((f) => `not-in-biography: ${f}`));
  });

  it('gives each of the four reasons, the rules before the model', async () => {
    const facts = [
      STILL_DROPPED[0],
      'Ferni has a dog named Biscuit',
      NAMELESS_LEAKS[0],
      'Ferni is an only child',
    ].map((fact, i) => ({ id: String(i), fact }));
    const ask = async () => '1 | Third of seven siblings.';
    const out = await planRetractions(facts, ['Biscuit'], BIO, 'Ferni', ask, true);
    expect(out.map((r) => r.reason)).toEqual([
      'not-his-life',
      'callers',
      'not-in-biography',
      'biography',
    ]);
  });

  it('a leak the rule drops never reaches the biography model', async () => {
    const seen: string[] = [];
    const ask = async (_system: string, input: string) => {
      seen.push(input);
      return 'NONE';
    };
    await planRetractions(stored, [], BIO, 'Ferni', ask, true);
    expect(seen.join('\n')).toContain(HIS_OWN[0]);
    expect(NAMELESS_LEAKS.filter((f) => seen.join('\n').includes(f))).toEqual([]);
  });
});

describe('createLedgerRecorder with the own-facts rules', () => {
  const extracted = [HIS_OWN[0], NAMELESS_LEAKS[0], NAMELESS_LEAKS[1]];
  const lines = [
    "I'd rather hike than run, honestly.",
    'Ha, I work night shifts as a nurse, and I have a son in third grade.',
  ];
  async function saved(env: Record<string, string>): Promise<string[]> {
    const rows: LedgerFact[] = [];
    const store: LedgerStore = {
      async save(_u, facts) {
        rows.push(...facts);
      },
      async recent() {
        return rows;
      },
    };
    const rec = createLedgerRecorder('u1', {
      store,
      extract: async () => extracted,
      env,
      ask: async () => 'NONE',
      callerNames: async () => [],
    });
    for (const line of lines) rec.add('ferni', line);
    await rec.flush();
    return rows.map((r) => r.fact);
  }

  it('on the save path: off stores the leaks and drops his own, on does the reverse', async () => {
    expect(await saved({ FERNI_SELF_MEMORY: 'on' })).toEqual(extracted.slice(1));
    expect(await saved({ FERNI_SELF_MEMORY: 'on', SELF_MEMORY_OWN_FACTS: 'on' })).toEqual([
      HIS_OWN[0],
    ]);
  });

  it('does nothing unless FERNI_SELF_MEMORY is on', async () => {
    expect(await saved({ SELF_MEMORY_OWN_FACTS: 'on' })).toEqual(extracted);
  });
});
