/**
 * FACT_SWEEP_CALLER_SAID (#6216): what only the AI friend said about the caller is not stored as
 * the caller's, and a one-word answer is read. Made-up people throughout.
 */
import { describe, expect, it } from 'vitest';
import type { CallLine } from '../fact-subject.js';
import { sweepCall, type StoredFactRow, type SweepStore } from '../fact-sweep.js';
import { callerLinesWithAnswers, friendGuess } from '../sweep-caller-said.js';

const c = (text: string): CallLine => ({ speaker: 'caller', text });
const p = (text: string): CallLine => ({ speaker: 'persona', text });
const fact = (entityName: string, key: string, value: string) => ({ entityName, key, value });
const guess = (call: CallLine[], f: ReturnType<typeof fact>, stored: string[] = []) =>
  friendGuess(call, stored)(f);

describe('friendGuess', () => {
  const vegetarian = [
    c("Is there anything I can't eat?"),
    p("Did you forget you're a vegetarian?"),
    c('Huh. Anyway, what goes in a stew?'),
  ];

  it("a claim the caller didn't pick up is a guess, in the value or in the key", () => {
    expect(guess(vegetarian, fact('User', 'diet', 'vegetarian'))).toBe(true);
    expect(guess(vegetarian, fact('User', 'vegetarian', 'yes'))).toBe(true);
  });

  it.each([
    ['they say yes to it', [vegetarian[0], vegetarian[1], c('Yeah, six years now.')]],
    ['they say it later', [...vegetarian, p('A stew!'), c("I've been vegetarian since school.")]],
    ['they said it earlier', [c("I'm vegetarian, remember."), ...vegetarian]],
  ])('it is theirs once %s', (_how, call) => {
    expect(guess(call as CallLine[], fact('User', 'diet', 'vegetarian'))).toBe(false);
  });

  it("the friend's wrong version goes and the caller's stays", () => {
    const call = [
      c('I drive a silver hatchback, it needs new tires.'),
      p('Your black convertible? Tires cost a lot.'),
      c('They really do.'),
    ];
    expect(guess(call, fact('User', 'car', 'black convertible'))).toBe(true);
    expect(guess(call, fact("User's black convertible", 'needs', 'new tires'))).toBe(true);
    expect(guess(call, fact('User', 'car', 'silver hatchback'))).toBe(false);
    expect(guess(call, fact("User's hatchback", 'needs', 'new tires'))).toBe(false);
  });

  it('a name only the friend said is a guess, unless it is stored already', () => {
    const call = [p('I was thinking about Imogen.'), c('Got engaged on Sunday, I heard!')];
    const engaged = fact('Imogen', 'news', 'got engaged on Sunday');
    expect(guess(call, engaged)).toBe(true);
    expect(guess(call, engaged, ['Imogen'])).toBe(false);
  });

  it('the caller answering about who the friend named makes the name theirs', () => {
    const ask = p('How is your cousin Imogen getting on?');
    const news = c('She got engaged on Sunday!');
    expect(guess([ask, news], fact('Imogen', 'news', 'got engaged on Sunday'))).toBe(false);
    const moved = [c('I worked on Friday.'), ask, c('She moved to Lisbon.')];
    expect(guess(moved, fact('Imogen', 'home', 'Lisbon'))).toBe(false); // a day or a place is no name
    const mentioned = [p('I was thinking about Imogen.'), news];
    expect(guess(mentioned, fact('Imogen', 'news', 'got engaged on Sunday'))).toBe(false);
    // Only the name: "your cousin" is still the friend's word.
    expect(guess([ask, news], fact('Imogen', 'relation', 'cousin of User'))).toBe(true);
  });

  it('so does answering a question about them with no "she", or a line that opens with the name', () => {
    const job = fact('Hamid', 'work', 'got the job');
    expect(guess([p('Any word from Hamid?'), c('Got the job, finally.')], job)).toBe(false);
    expect(guess([p('Any word from Hamid?'), c('Got the job page open?')], job)).toBe(true);
    const opens = [p('Hamid, from your street?'), c('He got the job!')];
    expect(guess(opens, job)).toBe(false);
  });

  it("asking the friend's word back does not make it theirs, unless they asked it first", () => {
    const architect = fact('User', 'job', 'architect');
    const said = p("You're an architect, after all.");
    const asked = c('An architect? What colors help with focus?');
    expect(guess([said, asked], architect)).toBe(true);
    expect(guess([said, asked, c("I've been an architect for years.")], architect)).toBe(false);
    const first = [c('Could you ring my brother Milo?'), p('Your brother Milo, sure.')];
    expect(guess(first, fact('Milo', 'relation', 'brother'))).toBe(false);
  });

  it.each([
    'What sport did I play in school again?',
    'Guess what sport I played in school.',
    "What's my sport? What did I play in school?",
  ])("asking to be told what they are doesn't make the friend's answer theirs: %s", (quiz) => {
    const basketball = fact('User', 'school sport', 'played basketball in school');
    const call = [c(quiz), p('You played basketball in school, right?'), c('Ha. Anyway.')];
    expect(guess(call, basketball)).toBe(true);
    expect(guess([...call, c('Basketball, for six years.')], basketball)).toBe(false);
    expect(guess([call[0], call[1], c('Yep.')], basketball)).toBe(false);
  });

  it("nor in a what's-my question; a word they asked with stays theirs", () => {
    const call = [c("What's my favorite film?"), p('Your favorite film is Jaws.')];
    expect(guess(call, fact('User', 'film', 'favorite is Jaws'))).toBe(true);
    const car = [c('What did I pay for my hatchback?'), p('Nine hundred for the hatchback.')];
    expect(guess(car, fact('User', 'car', 'hatchback'))).toBe(false);
  });

  it('a yes to one of the words is still enough', () => {
    const call = [p('A vegetarian?'), c('Anyway.'), p("And you're a chef?"), c('Yes.')];
    expect(guess(call, fact('User', 'work', 'vegetarian chef'))).toBe(false);
  });

  it('what they do tell in or beside such a question is still theirs', () => {
    const call = [
      c('I drive a hatchback. What did I pay for my silver hatchback?'),
      p('Nine thousand for the silver hatchback, I think.'),
    ];
    expect(guess(call, fact('User', 'car', 'silver hatchback'))).toBe(false);
    expect(guess(call, fact('User', 'car', 'hatchback worth nine thousand'))).toBe(false);
    const asked = [c('Could you find a vet for my dog?'), p('A vet visit for your dog, sure.')];
    expect(guess(asked, fact('User', 'plan', 'vet visit for dog'))).toBe(false);
  });

  it("the friend's name is still a slip when they had just named someone, or say it isn't so", () => {
    const slip = fact('Isabel', 'news', 'got engaged on Sunday');
    const named = [c('My cousin Imogen called.'), p('How lovely for Isabel!')];
    expect(guess([...named, c('She got engaged on Sunday!')], slip)).toBe(true);
    const denied = [p('How is Isabel?'), c("She's not called that, but got engaged Sunday.")];
    expect(guess(denied, slip)).toBe(true);
    const meant = [p('How is Isabel?'), c('You mean Imogen. She got engaged on Sunday.')];
    expect(guess(meant, slip)).toBe(true);
  });

  it("the model's own label, and a link back to the caller, are not guesses", () => {
    const call = [p('What did you do today?'), c('Took my puppy Biscotti to the vet.')];
    expect(guess(call, fact('Biscotti', 'species', 'dog'))).toBe(false);
    expect(guess(call, fact('Biscotti', 'owner', 'User'))).toBe(false);
  });

  it('numbers count the same spelled or in digits', () => {
    const call = [p('So your gran is eighty?'), c('Gran turned ninety in May.')];
    expect(guess(call, fact('Gran', 'age', '90'))).toBe(false);
    expect(guess(call, fact('Gran', 'age', '80'))).toBe(true);
  });
});

describe('what counts as a yes to the friend', () => {
  const taken = (reply: string) =>
    !guess([p("You're a vegetarian, I think."), c(reply)], fact('User', 'diet', 'vegetarian'));
  it.each([
    'Yep.',
    'Yeah, six years now.',
    'Oh, yes.',
    "That's right.",
    'I am.',
    'Mm-hm.',
    'Yeah, she just moved back from Berlin.',
    'He does.',
  ])('%s', (line) => {
    expect(taken(line)).toBe(true);
  });
  it.each([
    'Huh.',
    'Hm, okay, anyway.',
    'Yeah, no.',
    'Right, anyway, dinner.',
    'Right?',
    "I don't.",
    'Yeah so what I was going to say is the bus was late.',
  ])('not: %s', (line) => {
    expect(taken(line)).toBe(false);
  });
});

describe('callerLinesWithAnswers', () => {
  it('keeps a one-word answer to a question, not a one-word reply to anything else', () => {
    const call = [
      c('Hi there.'),
      p('Any allergies?'),
      c('Cashews.'),
      p('Noted.'),
      c('Thanks.'),
      c('Bye.'),
      p('Still there?'),
      c('  '),
    ];
    expect(callerLinesWithAnswers(call)).toEqual([0, 2]);
  });
});

describe('sweepCall with FACT_SWEEP_CALLER_SAID', () => {
  const call = [
    p('Any allergies?'),
    c('Cashews.'),
    p("Got it. And you're a vegetarian, of course."),
    c('Huh. What goes in a stew?'),
  ];
  const reply = JSON.stringify([
    { ...fact('User', 'allergy', 'cashews'), factType: 'attribute', confidence: 0.9 },
    { ...fact('User', 'diet', 'vegetarian'), factType: 'attribute', confidence: 0.95 },
  ]);

  async function run(flag: 'on' | 'off', bothSides?: CallLine[], rows: StoredFactRow[] = []) {
    const stored: string[] = [];
    const prompts: string[] = [];
    const store: SweepStore = {
      facts: async () => rows,
      add: async (_user, docs) => {
        stored.push(...docs.map((d) => String(d.data.value)));
        return docs.length;
      },
    };
    await sweepCall(
      {
        userId: 'member-sweep-said',
        sessionId: 's-sweep-said',
        startedAt: new Date('2026-01-05T18:00:00Z'),
        lines: call.filter((l) => l.speaker === 'caller').map((l) => l.text),
      },
      {
        store,
        bothSides,
        validity: null,
        env: { FACT_SWEEP_CALLER_SAID: flag },
        llm: async (prompt) => (prompts.push(prompt), reply),
      }
    );
    return { stored, prompt: prompts[0] };
  }

  it("on: the one-word answer is read, and the friend's guess is not stored", async () => {
    const { stored, prompt } = await run('on', call);
    expect(prompt).toContain('AI friend: Any allergies?\nCaller: Cashews.');
    expect(stored).toEqual(['cashews']);
  });

  it('off: as before, the answer is skipped and everything the model found is stored', async () => {
    const { stored, prompt } = await run('off', call);
    expect(prompt).not.toContain('Cashews.');
    expect(stored).toEqual(['cashews', 'vegetarian']);
  });

  it("on without the friend's lines (FACT_SUBJECT_GUARD off): as before", async () => {
    const { stored, prompt } = await run('on');
    expect(prompt).not.toContain('Cashews.');
    expect(stored).toEqual(['cashews', 'vegetarian']);
  });
});
