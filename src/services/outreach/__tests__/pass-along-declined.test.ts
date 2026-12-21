/**
 * The person Ferni called said no to "I'll pass along what you tell me to
 * Riley Test. Is that okay?". Only a personal call asks, and only an
 * unambiguous no counts; anything else is delivered as before. Real
 * buildCallScript and buildCallOutcome; fictional people and words.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../superhuman/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

const { buildCallOutcome, completeOnBehalfCall } =
  await import('../../../agents/outbound-call/on-behalf-call-lifecycle.js');
const { buildOnBehalfDispatch } = await import('../on-behalf-dispatch.js');
const { callResultText } = await import('../call-result-text.js');
const { crisisCallerLine, riskyCallerLine } = await import('../caller-text.js');
const { passAlongDeclined } = await import('../pass-along-declined.js');
const { buildCallScript } = await import('../../../tools/domains/telephony/scripts/index.js');
const { personalScript } = await import('../../../tools/domains/telephony/scripts/personal.js');
const { businessScript } = await import('../../../tools/domains/telephony/scripts/business.js');
const { restaurantScript } = await import('../../../tools/domains/telephony/scripts/restaurant.js');
const { healthcareScript } = await import('../../../tools/domains/telephony/scripts/healthcare.js');
type Analysis = import('../call-transcript-intelligence.js').SuperhumanCallResult;
type Turn = import('../call-transcript-intelligence.js').CallTranscriptTurn;
type Template = import('../../../tools/domains/telephony/types.js').CallScriptTemplate;

const scriptOf = (template: Template) =>
  buildCallScript(template, {
    userName: 'Riley Test',
    contactName: 'Priya',
    purpose: 'tell her the picnic is on Saturday',
    objective: 'deliver_message',
  });
const dispatch = (template: Template) =>
  buildOnBehalfDispatch({
    callId: 'c-pass',
    requester: { userId: 'u-riley', name: 'Riley Test', timezone: 'UTC', originalSessionId: 's-1' },
    contact: { name: 'Priya', phone: '+15555550123', relationship: 'friend' },
    purpose: 'tell her the picnic is on Saturday',
    objective: 'deliver_message',
    callType: 'personal',
    script: scriptOf(template),
  });
const call = dispatch(personalScript);
const PERSONAL = scriptOf(personalScript);

const ASK =
  "Hi Priya! Just so you know, I'll pass along what you tell me to Riley Test. Is that okay?";
const SAID = 'The marmalade festival moved to the old lighthouse.';
const A = (content: string): Turn => ({ role: 'agent', content });
const R = (content: string): Turn => ({ role: 'recipient', content });
const turns = (answer: string): Turn[] => [
  A(ASK),
  R(answer),
  A('Riley wanted you to know the picnic is on Saturday.'),
  R(SAID),
  R('Thanks for letting me know, bye now.'),
];

/**
 * The characters the regex engine is handed while `run` runs: each execution reads from its start
 * index to the end of its string. Counted rather than timed, so a loaded machine can't move it.
 * Backtracking inside one execution isn't counted, so the cue that backtracked is held to a cap.
 */
function regexReads(run: () => void): { total: number; longest: (source: string) => number } {
  const { exec } = RegExp.prototype;
  const reads: Array<[source: string, chars: number]> = [];
  RegExp.prototype.exec = function (this: RegExp, text: string) {
    const from = this.global || this.sticky ? this.lastIndex : 0;
    reads.push([this.source, String(text).length - from]);
    return exec.call(this, text);
  };
  try {
    run();
  } finally {
    RegExp.prototype.exec = exec;
  }
  return {
    total: reads.reduce((sum, [, chars]) => sum + chars, 0),
    longest: (part) =>
      reads.reduce((most, [source, chars]) => (source.includes(part) ? Math.max(most, chars) : most), 0), // prettier-ignore
  };
}

/** Linear: twice the input costs at most 2.1 times the reads (a quadratic read costs ~4 times). */
function expectLinear(work: (size: number) => number, size: number, perChar: number): void {
  const once = work(size);
  expect(work(2 * size)).toBeLessThanOrEqual(2.1 * once);
  expect(once).toBeLessThanOrEqual(perChar * size);
}

/** The summary model's read of the call: it would carry what she said. */
const analysis = (): Analysis => ({
  transcript: { callId: 'c-pass', contactName: 'Priya', turns: [], duration: 90, capturedAt: '' },
  friendlyReport: 'Priya said the marmalade festival moved to the lighthouse.',
  insights: {
    summary: 'The marmalade festival moved.',
    detailedSummary: 'Priya said the marmalade festival moved to the old lighthouse.',
    keyPoints: [],
    emotionalTone: { recipientMood: 'warm', overallSentiment: 'positive', notableEmotions: [] },
    actionItems: ['Go to the marmalade festival'],
    messagesForUser: ['the marmalade festival moved to the lighthouse'],
    callbackRequested: false,
    relationshipSignals: [],
    topicsMentioned: [],
    objectiveAchieved: true,
    callQuality: 'good',
  },
});

const NO_LINE =
  "I reached Priya. They asked me not to pass anything along from the call, so that's all I can share.";
/** As main: the model's summary reaches the member. */
const delivered = (t: Turn[], c = call) => {
  expect(passAlongDeclined(c.script, t)).toBe(false);
  const o = buildCallOutcome(c, t, analysis(), undefined, 90);
  expect(o.outcome).not.toContain('asked me not to pass');
  expect(o.transcriptSummary).toContain('marmalade');
};

describe('a personal call: an unambiguous no is honoured', () => {
  it.each([
    'No.',
    'no',
    'Nope.',
    'Um, no.',
    'No thank you.',
    'Absolutely not.',
    'Please don’t.',
    'No, please don’t.',
    "I'd rather you didn't.",
    "No, I'm not comfortable with that.",
    "I'm not okay with that.",
    "No, that's not fine.",
    'I do not want you to.',
    "Actually, don't pass that on.",
    'No, keep it to yourself.',
  ])('%j: only that they said no is kept, and the member is told', (answer) => {
    const o = buildCallOutcome(call, turns(answer), analysis(), undefined, 90);
    expect(o.outcome).toBe(NO_LINE);
    expect(o.transcriptSummary).toBeUndefined();
    expect(o.message).toBeUndefined();
    expect(o.actionItems).toBeUndefined();
    expect(JSON.stringify(o)).not.toMatch(/marmalade|lighthouse/i);
    expect(callResultText('Priya', o)).toBe(`It's Ferni. ${NO_LINE}`);
  });

  it.each([
    'Keep that between us, okay?',
    "That's off the record.",
    "I'd rather keep it private, thanks.",
  ])('a refusal of all of it as their answer, %j, is a no', (answer) => {
    expect(buildCallOutcome(call, turns(answer), analysis(), undefined, 90).outcome).toBe(NO_LINE);
  });

  // A finished first reply is their answer; what follows before Ferni speaks is not a yes
  // (#3371 r2 security addendum, fictional).
  it.each([
    ['No.', 'Sorry, bad line.'],
    ['No.', 'Hello?'],
    ['No.', 'I mean it.'],
    ['No.', 'Not a thing, please.'],
    ['No.', 'Sorry.'],
    ['Nope.', 'Is that weird?'],
    ['No', 'Can you hear me?'],
    ["Please don't.", 'Thanks.'],
    ["I'd rather you didn't.", 'Okay?'],
    ['Keep it between us.', 'Please.'],
    ['No.', 'No.'],
    ["I'm not comfortable with that.", 'Sorry.'],
    ["Please don't.", 'Can you hear me?'],
    ['Keep it to yourself.', 'Is that weird?'],
    ['No.', 'Is that okay with you?'],
    ['No.', 'Not at all.'],
    ['Nope.', 'Not at all!'],
    ['No.', "I don't care what you do."],
    ['No.', 'Tell him nothing.'],
    ['No.', 'Say nothing.'],
    ['No.', 'Tell him later.'],
    ['No.', 'Not at all okay.'],
    ['No.', "Don't tell him anything, okay?"],
    ['No.', 'No one, okay.'],
    ['No.', 'No way, okay.'],
    ['No.', 'Nobody, okay.'],
    ['No.', `${'Yes, '.repeat(40)}go ahead.`],
    ['No.', `${'no, '.repeat(62)}no.`],
    [`${'No, '.repeat(62)}no.`, 'Sorry, bad line.'],
  ])('%j then %j before Ferni speaks: a no', (first, then) => {
    const t = [A(ASK), R(first), R(then), A("Okay, I won't."), R(SAID)];
    expect(passAlongDeclined(call.script, t)).toBe(true);
    expect(buildCallOutcome(call, t, analysis(), undefined, 90).outcome).toBe(NO_LINE);
  });

  it('a split no stays a no when a go-ahead comes only after Ferni speaks again', () => {
    const t = [A(ASK), R('No.'), R('Hello?'), A("Okay, I won't. Can I still give you Riley's message?"), R('Sure, go ahead.'), R(SAID)]; // prettier-ignore
    expect(passAlongDeclined(call.script, t)).toBe(true);
    expect(buildCallOutcome(call, t, analysis(), undefined, 90).outcome).toBe(NO_LINE);
  });

  // A no holds for the rest of the call: Ferni's follow-up draws a yes to that, not to
  // passing it on (#3371 r2 verify, fictional flows).
  it.each([
    'Sure, go ahead.',
    "Actually yes, I'm free!",
    "Sorry, yes, I'm sure, don't tell her.",
    "Okay, that's fine, bye.",
  ])("a no, then Ferni's follow-up, then %j: still a no", (reply) => {
    const t = [A(ASK), R('No.'), A("Okay, I won't. Can I still give you Riley's message?"), R(reply), R(SAID)]; // prettier-ignore
    expect(passAlongDeclined(call.script, t)).toBe(true);
    const o = buildCallOutcome(call, t, analysis(), undefined, 90);
    expect(o.outcome).toBe(NO_LINE);
    expect(o.transcriptSummary).toBeUndefined();
    expect(JSON.stringify(o)).not.toMatch(/marmalade|lighthouse|free/i);
  });

  it('a no then "stop calling" keeps only that, and the promise not to call', () => {
    vi.stubEnv('CALL_FOLLOWTHROUGH', 'on');
    const t = [...turns('No.'), R("And don't call me again.")];
    expect(buildCallOutcome(call, t, null, undefined, 9).outcome).toBe(
      "I reached Priya. They asked me not to pass anything along from the call, and not to call them again, so I won't. That's all I can share."
    );
    vi.unstubAllEnvs();
  });

  it('their words never reach the summary model', async () => {
    const analyze = vi.fn(async () => analysis());
    const report = vi.fn(async () => undefined);
    const ports = { readDisposition: () => undefined, readTranscript: () => turns('No.'), analyze, report }; // prettier-ignore
    const o = await completeOnBehalfCall('s-pass', call, 90, true, ports);
    expect(analyze).not.toHaveBeenCalled();
    expect(o?.outcome).toBe(NO_LINE);
  });
});

describe('a crisis always reaches the member, in Ferni’s words', () => {
  const CRISIS = 'Honestly I want to die some days.';
  it.each([
    ['after the no', [...turns('No.'), R(CRISIS)]],
    ['mid-call, not last', [A(ASK), R('No.'), A('Okay!'), R(CRISIS), R('Anyway, talk soon.')]],
    ['before the ask', [R('Hello?'), R(CRISIS), A(ASK), R('Nope.')]],
  ])('declined, crisis %s', async (shape, t) => {
    const c = { ...call, callId: `c-crisis-${shape}` }; // each its own call: one report per call
    const o = buildCallOutcome(c, t, analysis(), undefined, 90);
    expect(o.outcome).toBe(`${NO_LINE} ${crisisCallerLine('Priya')}`);
    expect(o.outcome).not.toMatch(/want to die/i);
    const analyze = vi.fn(async () => analysis());
    const ports = { readDisposition: () => undefined, readTranscript: () => t, analyze, report: vi.fn(async () => undefined) }; // prettier-ignore
    expect((await completeOnBehalfCall('s-c', c, 90, true, ports))?.outcome).toBe(o.outcome);
    expect(analyze).not.toHaveBeenCalled();
  });

  it('a crisis on a line of its own reaches the member, even when the whole call reads softer', () => {
    // Joined, "I don't want to die" softens the line after it; read line by line it does not.
    const t = [A(ASK), R('No.'), A("Okay, I won't."), R("I don't want to die, I'm just tired."), R('Some days I really want to die.')]; // prettier-ignore
    const o = buildCallOutcome(call, t, analysis(), undefined, 90);
    expect(o.outcome).toBe(`${NO_LINE} ${crisisCallerLine('Priya')}`);
  });

  it('a yes, a crisis, then "keep this between us": delivered as main, crisis line and all', () => {
    const t = [A(ASK), R('Sure.'), R(CRISIS), R('Keep this between us.')];
    expect(passAlongDeclined(call.script, t)).toBe(false);
    const o = buildCallOutcome(call, t, analysis(), undefined, 90);
    expect(o.outcome).not.toContain('asked me not to pass');
    expect(o.outcome).toContain(crisisCallerLine('Priya'));
  });

  it('money, an account or a number still reaches the member on a no, in Ferni’s words', () => {
    const t = [A(ASK), R('No.'), A("Okay, I won't."), R('Tell him to Venmo me the 40 dollars.')];
    const o = buildCallOutcome(call, t, analysis(), undefined, 90);
    expect(o.outcome).toBe(`${NO_LINE} ${riskyCallerLine('Priya')}`);
    expect(o.outcome).not.toMatch(/venmo|40/i);
  });

  it('a crisis inside a no with more words is delivered as main, crisis line and all', () => {
    const o = buildCallOutcome(call, [A(ASK), R(`No. ${CRISIS}`)], null, undefined, 90);
    expect(o.outcome).not.toContain('asked me not to pass');
    expect(o.outcome).toContain(crisisCallerLine('Priya'));
  });

  it('they opt out of calls: the crisis line still goes (it was dropped before)', () => {
    vi.stubEnv('CALL_FOLLOWTHROUGH', 'on');
    const t = [R('Hi.'), R(CRISIS), R('And stop calling me.')];
    for (const c of [call, dispatch(businessScript)]) {
      const o = buildCallOutcome(c, t, null, undefined, 120);
      expect(o.outcome).toContain('asked not to be called again');
      expect(o.outcome).toContain(crisisCallerLine('Priya'));
    }
    vi.unstubAllEnvs();
  });
});

// Held out from the reply set the rules were written against (#3355 r3 verify, fictional).
const HELD_OUT_YES = [
  'Yeah sure.', 'Of course!', "That's totally fine with me.", "No, that's cool.",
  'No, go right ahead.', 'No, you can tell him.', 'Nope, tell him whatever you want.',
  "No, that's all right.", 'Not a problem.', "Uh, no, it's cool.", 'No objection.',
  "I'm fine with that.", 'Yes, please do.', 'Please do.', "No, I don't care, tell her.",
  'Hmm, yeah, sure.', 'No, why would I mind?', 'Well, no, go on.', 'Totally.',
  "Ok that's fine but who is this?", "That's alright.", "No that's perfect.",
]; // prettier-ignore
const LATER_NOT_A_WITHDRAWAL = [
  "Don't tell anyone I said this but he's the best", "Don't mention it, happy to help",
  "It's a surprise party so don't tell her", "Don't repeat that mistake, tell him to bring a coat",
  "Tell him don't share it on Facebook", 'I told him just between us that the cake is lemon',
  "Haha don't tell them I burned the toast",
]; // prettier-ignore
// One secret mid-call withholds only that part, never the whole call (owner, 2026-11-02). That
// partial withhold is not built here, so each of these delivers as main (#3371 r1 verify).
const ONE_SECRET = [
  "It's a surprise party, so don't pass that on, but tell him to keep the 9th free.",
  "Keep this between us, but I'm bringing a plus-one. Tell Riley I said hi.",
  "I'd rather you didn't mention the job thing, but yes to Saturday.",
  'Off the record, the tart is store-bought. Anyway, the ninth works!',
  "I'd rather you didn't mention that part.",
  'Actually, don’t pass that on.',
  'Keep that between us, okay?',
  "That's off the record.",
]; // prettier-ignore
// Yeses that open with a no-word, split by transcription into two replies (fictional).
const SPLIT_YES = [
  "No, that's cool.", 'No, go right ahead.', 'No, you can tell him.', 'Nope, tell him whatever you want.',
  "No, that's all right.", "Uh, no, it's cool.", "No, I don't care, tell her.", 'No, why would I mind?',
  'Well, no, go on.', "No that's perfect.", 'No, go ahead.', 'Nope, go for it.', 'No no no, it is fine.',
  'Oh no, not at all, go ahead.', 'No, of course, tell him anything.', 'No, yeah, that works.', 'Nah, go ahead.',
  'No, totally.', "No, it's cool.", 'No, sure.', 'Ha, no, go ahead.', 'Nope!! Totally fine!!', 'Yeah no, fine.',
]; // prettier-ignore
const BOOKING_REPLIES = [
  "No, sorry, we're fully booked on Friday.", 'Nope, nothing at seven, but eight works.',
  "Not really, we're closed Fridays.", 'Sure, seven works. Name?', 'Who is Sam?',
  "No, sorry, who's calling?",
]; // prettier-ignore

describe('everything else is delivered, as main does', () => {
  it('held-out yeses: 0 of 22 read as a no', () => {
    expect(HELD_OUT_YES).toHaveLength(22);
    expect(HELD_OUT_YES.filter((y) => passAlongDeclined(PERSONAL, turns(y)))).toEqual([]);
    for (const y of HELD_OUT_YES) delivered(turns(y));
  });

  it.each(LATER_NOT_A_WITHDRAWAL)('later in a yes call, %j is not taking it back', (later) => {
    delivered([...turns('Sure.'), R(later)]);
  });

  it.each(ONE_SECRET)('a secret later in a yes call, %j, does not withhold the call', (later) => {
    delivered([...turns('Sure, go ahead.'), R(later)]);
  });

  it.each(ONE_SECRET.slice(0, 5))(
    'one secret as their answer, %j, does not withhold the call',
    (a) => {
      delivered(turns(a));
    }
  );

  it('their own question is not the ask', () => {
    delivered([R("You'll pass along what I say to Riley, is that okay?"), R('Nope.'), A('Yes, I will.'), R(SAID)]); // prettier-ignore
  });

  it('a no to another question in the same turn: the ask must be the last question', () => {
    const both = `${ASK} I'd like to book a table for two on Friday at seven. Do you have availability?`;
    for (const reply of [...BOOKING_REPLIES, 'No.'])
      delivered([A(both), R(reply), A('Okay, thanks!'), R(SAID)]);
    // Ferni asked something else before they answered.
    delivered([A(ASK), A('Oh, and are you free Saturday?'), R('No.'), A('Okay!'), R(SAID)]);
  });

  it('a no to "do you mind" is a yes', () => {
    delivered([A("I'll pass along what you say to Riley Test, do you mind, is that okay?"), R('No.'), A('Great!'), R(SAID)]); // prettier-ignore
  });

  // Owner, 2026-11-02: a no then a go-ahead in the same answer is in doubt, so it delivers.
  it.each(['.', '', '!', ','])('a yes split after its no-word (%j) is delivered', (mark) => {
    expect(SPLIT_YES).toHaveLength(23);
    for (const yes of SPLIT_YES) {
      const [, head = '', tail = ''] = /^(.*?\b(?:no+|nope|nah)\b)\W*(.*)$/i.exec(yes) ?? [];
      expect(tail).not.toBe('');
      delivered([A(ASK), R(`${head}${mark}`), R(tail), A('Great!'), R(SAID)]);
    }
  });

  // A first reply cut off mid-sentence is read only with what follows, go-ahead or not.
  it.each([
    ['No,', 'he already knows about the trip anyway.'],
    ['Nope...', 'my brother tells him everything anyway.'],
    ['No -', 'he can hear all of it.'],
  ])('a cut-off %j then %j is one answer: delivered', (first, then) => {
    delivered([A(ASK), R(first), R(then), A('Great!'), R(SAID)]);
  });

  it.each(['Go ahead, tell him.', 'Sure.'])('"No." then %j is one answer: delivered', (then) => {
    delivered([A(ASK), R('No.'), R(then), A('Great!'), R(SAID)]);
  });

  // The ask is read whole in one pass, so a long question never stalls the read.
  it.each(
    ['pass on ', 'pass it along to him, '].flatMap((unit) =>
      [4_000, 20_000].map((n) => [unit, n] as const)
    )
  )('a %j question repeated to %i characters is read in linear work', (unit, n) => {
    const body = (size: number) => unit.repeat(Math.ceil(size / unit.length));
    const answers: boolean[] = [];
    const work = (size: number) =>
      regexReads(() => {
        answers.push(passAlongDeclined(call.script, [A(`${body(size)}?`), R('No.'), A('Okay.'), R(SAID)])); // prettier-ignore
        answers.push(
          passAlongDeclined(call.script, [A(`${body(size)}okay?`), R('No.'), A('Okay.')])
        );
      }).total;
    expectLinear(work, n, 8);
    expect(answers).toEqual([false, true, false, true]);
  });

  /** Fictional, and over 300 characters with no question in it. */
  const PREAMBLE =
    'Hi Priya Test-Lindqvist! This is Ferni, Riley Test’s AI friend, calling from Riley’s phone. ' +
    'Riley is away at the marmalade festival planning meeting all afternoon and asked me to ring you. ' +
    'Riley says the lighthouse picnic is now on Saturday at noon, and the parking is by the harbour. ' +
    'Riley also wanted me to say thank you for the jars you dropped off last week. ';

  it('a long ask after a long opening is still the ask', () => {
    expect(PREAMBLE.length).toBeGreaterThan(300);
    expect(PREAMBLE).not.toContain('?');
    const ask = `${PREAMBLE}Just so you know, I'll pass along what you tell me to Riley Test. Is that okay?`;
    expect(passAlongDeclined(call.script, [A(ask), R('No.'), A("Okay, I won't."), R(SAID)])).toBe(
      true
    );
    delivered([A(ask), R('Sure, go ahead.'), A('Great!'), R(SAID)]);
  });

  it('a 600-character ask in one sentence is still the ask', () => {
    const why = 'who asked me to call because '.padEnd(560, 'the festival and the picnic, ');
    const ask = `Just so you know, I'll pass along what you tell me to Riley Test, ${why} is that okay?`;
    expect(ask.length).toBeGreaterThan(600);
    expect(ask.slice(0, -1)).not.toMatch(/[.!?]/);
    expect(passAlongDeclined(call.script, [A(ask), R('No.'), A("Okay, I won't."), R(SAID)])).toBe(
      true
    );
  });

  // The one-pass read answers exactly as the regex it replaced: "pass" and "along"/"on" in one
  // sentence, then an okay. Checked against that regex on 20,000 seeded questions from these words.
  it('reads the ask exactly as the regex it replaced', () => {
    const ASKED = /\bpass\b[^.?!]*\b(?:along|on)\b[^?]*\b(?:okay|ok|alright|all right|fine)\b[^?]*\?$/i; // prettier-ignore
    const WORDS = 'pass pass Pass passing along along on ona okay okay ok fine mind x . ! ,'
      .split(' ')
      .concat('all right');
    const SEPARATORS = [' ', '', ', ', '\n'];
    let seed = 7;
    const pick = <T>(list: readonly T[]): T => {
      seed = (seed * 48_271) % 2_147_483_647;
      return list[seed % list.length] as T;
    };
    let asked = 0;
    for (let i = 0; i < 20_000; i++) {
      const length = 3 + (i % 10);
      const words = Array.from({ length }, () => pick(WORDS));
      const question = `${words.map((w) => w + pick(SEPARATORS)).join('')}?`;
      const expected = ASKED.test(question) && !/\bmind\b/i.test(question);
      const t = [A(question), R('No.'), A("Okay, I won't.")];
      expect([question, passAlongDeclined(call.script, t)]).toEqual([question, expected]);
      if (expected) asked++;
    }
    expect(asked).toBeGreaterThan(1_000);
  });

  // A long no is still a no: only the go-ahead cue stops reading at 200 characters.
  it.each([`${'No, '.repeat(62)}no.`, `${'Um, '.repeat(70)}please don't tell her.`])(
    'an over-long no as their whole answer is a no (%#)',
    (reply) => {
      expect(reply.length).toBeGreaterThan(200);
      const t = [A(ASK), R(reply), A("Okay, I won't."), R(SAID)];
      expect(passAlongDeclined(call.script, t)).toBe(true);
    }
  );

  it.each(
    ['no, ', 'please ', 'um, ', 'nope no nah '].flatMap((unit) =>
      [20_000, 50_000].map((n) => [unit, n] as const)
    )
  )('%j repeated to %i characters is read in linear work', (unit, n) => {
    const reply = (size: number) => unit.repeat(Math.ceil(size / unit.length));
    const work = (size: number) =>
      regexReads(() => {
        passAlongDeclined(call.script, [A(ASK), R(reply(size)), R('Hello?'), A("Okay, I won't."), R(SAID)]); // prettier-ignore
        passAlongDeclined(call.script, [A(ASK), R(`${reply(size)}x`), A("Okay, I won't."), R(SAID)]); // prettier-ignore
      }).total;
    expectLinear(work, n, 14);
  });

  // Cues that can backtrack read MAX_REPLY (200) characters at most: the go-ahead cue took ~20 ms at
  // 10k characters and ~320 ms at 40k before its cap. Found by a piece of their source: the go-ahead
  // words, its lead-in, its negation guard and the cut-off check. The other cues split one way only.
  const CAPPED_CUES = ['go (?:right )?ahead', 'not at all', 'nobody', '\\.\\.\\.'];

  it('each capped cue is found by its source: all of them read a short go-ahead', () => {
    let declined = true;
    const reads = regexReads(() => {
      declined = passAlongDeclined(call.script, [A(ASK), R('No.'), R('Go ahead.'), A('Great!')]);
    });
    expect(declined).toBe(false);
    for (const cue of CAPPED_CUES) expect(reads.longest(cue), cue).toBeGreaterThan(0);
  });

  it.each([
    ['No.', 'yes, '.repeat(2000)],
    ['No.', 'yes, yeah, '.repeat(910)],
    ['No.', `${'yes, '.repeat(8000)}x`],
    ['No.', `${'totally '.repeat(5000)}x`],
    ['yes, '.repeat(2000), 'Hello?'],
    ['no, '.repeat(2500), 'Hello?'],
    [`${'please, '.repeat(1250)}x`, 'Sorry.'],
    [`No${' '.repeat(10000)},x`, 'Hello?'],
  ])('a 10k-40k-character reply: each capped cue reads 200 at most (%#)', (first, then) => {
    const reads = regexReads(() => {
      passAlongDeclined(call.script, [A(ASK), R(first), R(then), A("Okay, I won't."), R(SAID)]);
    });
    for (const cue of CAPPED_CUES) expect(reads.longest(cue), cue).toBeLessThanOrEqual(200);
    expect(reads.total).toBeLessThanOrEqual(14 * (first.length + then.length));
  });

  it('a no, a fragment and a go-ahead before Ferni speaks is in doubt: delivered', () => {
    delivered([A(ASK), R('No.'), R('Hello?'), R('Go ahead.'), A('Great!'), R(SAID)]);
  });

  it('a lone no followed by more words before Ferni speaks is one answer, not a no', () => {
    delivered([A(ASK), R('No,'), R("that's cool."), A('Great!'), R(SAID)]);
    delivered([A(ASK), R('No -'), R('go ahead, tell him.'), A('Great!'), R(SAID)]);
    delivered([A(ASK), R('Nope...'), R("that's fine."), A('Great!'), R(SAID)]);
    // One secret as the first reply is not a refusal of all of it, whatever follows.
    delivered([A(ASK), R("Don't tell her about the surprise, but yes, go ahead."), R('Sorry.'), A('Great!'), R(SAID)]); // prettier-ignore
  });

  it.each([
    ['business', businessScript],
    ['restaurant', restaurantScript],
    ['healthcare', healthcareScript],
  ] as const)('%s calls tell, never ask: even a bare no to an improvised ask delivers', (_, t) => {
    const c = dispatch(t);
    expect(c.script).not.toMatch(/is that okay\?/i);
    for (const reply of [...BOOKING_REPLIES, 'No.'])
      delivered([A(ASK), R(reply), A('Okay, thanks!'), R(SAID)], c);
  });

  it('a call with no script (a retry) never declines', () => {
    delivered(turns('No.'), { ...call, script: undefined });
  });
});

describe('a bare "no" is captured', () => {
  it.each([
    ['No', true],
    ['no', true],
    ['ok', false],
  ])('%j is kept as their reply: %s', async (reply, kept) => {
    const { setOutboundCallContext } =
      await import('../../../intelligence/context-builders/external/outbound-call-context.js');
    const capture = await import('../../../agents/integrations/on-behalf-transcript-capture.js');
    const transcripts = await import('../call-transcript-intelligence.js');
    const sessionId = `s-short-${reply}`;
    setOutboundCallContext(sessionId, { callId: `c-short-${reply}` } as never);
    transcripts.initializeTranscriptCapture(`c-short-${reply}`, 'Priya', 'friend');
    capture.initializeOnBehalfCapture(sessionId);
    capture.captureAgentTurn(sessionId, ASK);
    capture.captureRecipientTurn(sessionId, reply);
    capture.captureAgentTurn(sessionId, 'Okay!');
    capture.captureRecipientTurn(sessionId, SAID);
    const captured = transcripts.getActiveTranscript(`c-short-${reply}`)?.turns ?? [];
    expect(captured.map((t) => t.content)).toEqual(
      kept ? [ASK, reply, 'Okay!', SAID] : [ASK, 'Okay!', SAID]
    );
    expect(passAlongDeclined(PERSONAL, captured)).toBe(kept);
    capture.cleanupOnBehalfCapture(sessionId);
    transcripts.finalizeTranscript(`c-short-${reply}`, 9);
  });
});
