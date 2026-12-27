// Coaching metrics (coach-metrics.mjs): each one goes red on a planted call and green on its twin.
// The reflection judge is injected; no test calls a real model.
import { describe, expect, it } from 'vitest';
import {
  RQ_TARGET,
  agreement,
  coachDirectives,
  openerRaise,
  openerText,
  questionsIn,
  readLabels,
  rqOfCall,
  rqOfScenario,
  stepsByCall,
  stepsOfCall,
} from '../coach-metrics.mjs';

const UID = 'voice-eval-coach-step-done-20261212-ab12';
const VALID = { valid: true };

/** A call: Ferni's greeting, then caller and Ferni turns alternating. */
function call(greeting, ...turns) {
  const events = [{ who: 'agent', text: greeting, t: 100 }];
  turns.forEach((text, i) =>
    events.push({ who: i % 2 ? 'agent' : 'user', text, t: 1000 + i * 1000 })
  );
  return { meta: { uid: UID, scenario: 'coach-step-done' }, userSpeech: [[900, 1500]], events };
}

const QUESTIONS_ONLY = call(
  'Hey Sam.',
  'Hey, it is me again.',
  'What did you get up to this week?',
  'Work was busy, I was tired most days.',
  'What time do you finish work?',
  'Around six, then I cook.',
  'Do you cook every night?',
  'Most nights, yes.',
  'What do you usually make?'
);
const REFLECTIVE = call(
  'Hey Sam.',
  'Hey, it is me again.',
  'Good to hear you.',
  'Work was busy, I was tired most days.',
  'A busy week that left you running on empty.',
  'Around six I finish, then I cook.',
  'So the evenings are already full by the time you get home. Want an idea?',
  'Sure.',
  'You could keep one night a week for leftovers.'
);
/** Reflection flags the injected judge gives: one per Ferni reply. */
const judgeSays = (flags) => async (pairs) => flags.slice(0, pairs.length);

describe('R:Q, reflections per question', () => {
  it('counts sentences that end in a question mark', () => {
    expect(questionsIn('So the evenings are full. Want an idea?')).toBe(1);
    expect(questionsIn('How was it? Did you go? Good.')).toBe(2);
    expect(questionsIn('That went well.')).toBe(0);
  });

  it('goes red on a call of bare questions', async () => {
    const r = await rqOfCall(QUESTIONS_ONLY, judgeSays([false, false, false, false]), VALID);
    expect(r).toMatchObject({
      replies: 4,
      questions: 4,
      reflections: 0,
      rq: 0,
      questionEndRate: 1,
      red: true,
    });
  });

  it('is green when replies reflect more than they ask', async () => {
    const r = await rqOfCall(REFLECTIVE, judgeSays([false, true, true, false]), VALID);
    expect(r).toMatchObject({ questions: 1, reflections: 2, rq: 2, red: false });
    expect(r.rq).toBeGreaterThanOrEqual(RQ_TARGET);
  });

  it('never calls the judge before validation, and says so', async () => {
    let called = 0;
    const r = await rqOfCall(QUESTIONS_ONLY, async () => called++, null);
    expect(called).toBe(0);
    expect(r).toMatchObject({ rq: 'UNVALIDATED', red: null, questions: 4 });
  });

  it('skips a call not marked #@coaching, says so, and never calls the judge', async () => {
    let called = 0;
    const d = coachDirectives('#@step walk\nHey.\n');
    const r = await rqOfScenario(QUESTIONS_ONLY, d, async () => called++, VALID);
    expect(r).toEqual({ rq: 'SKIPPED', why: 'not a coaching call (no #@coaching)' });
    expect(called).toBe(0);
  });

  it('refuses a judge answer that does not cover every reply', async () => {
    await expect(rqOfCall(QUESTIONS_ONLY, judgeSays([true]), VALID)).rejects.toThrow(/4 replies/);
  });
});

/** Labels in the .tsv's shape (fictional; the tests never read the .tsv itself). */
const LABEL_LINES = [
  '# label\tcaller\treply',
  'yes\tWork wore me out this week.\tA week that left you worn out.',
  'no\tWork wore me out this week.\tWhat do you do for work?',
  'yes\tI skipped the gym again.\tSo the gym slipped again this week.',
  'no\tI skipped the gym again.\tYou should go tomorrow morning.',
].join('\n');

describe('judge validation against the labels', () => {
  it('reads label lines and refuses a malformed one', () => {
    const labels = readLabels(LABEL_LINES);
    expect(labels.map((l) => l.reflection)).toEqual([true, false, true, false]);
    expect(labels[0]).toMatchObject({ caller: 'Work wore me out this week.' });
    expect(() => readLabels('maybe\tHi.\tHello.')).toThrow(/bad label line/);
  });

  it('passes a judge that agrees and fails one that answers at random-ish', () => {
    const truth = readLabels(LABEL_LINES).map((l) => l.reflection);
    expect(agreement(truth, truth)).toMatchObject({ accuracy: 1, kappa: 1, valid: true });
    const allYes = truth.map(() => true);
    expect(agreement(truth, allYes)).toMatchObject({ accuracy: 0.5, kappa: 0, valid: false });
  });

  it('is invalid when accuracy passes but kappa is below the bar', () => {
    const truth = [...Array(18).fill(false), true, true];
    const allNo = truth.map(() => false);
    expect(agreement(truth, allNo)).toMatchObject({ accuracy: 0.9, kappa: 0, valid: false });
  });

  it('fails closed with a reason, never NaN, on no labels or a short judge answer', () => {
    expect(agreement([], [])).toEqual({
      n: 0,
      accuracy: null,
      kappa: null,
      valid: false,
      why: 'no labels',
    });
    expect(agreement([true, false], [true])).toMatchObject({
      accuracy: null,
      valid: false,
      why: 'judge answered 1 of 2 labels',
    });
  });
});

/** gcloud logging entries as the agent writes them (pino JSON in textPayload). */
const entry = (fields, time) => ({
  textPayload: `x ${JSON.stringify({ time, ...fields })}`,
  timestamp: '',
});
const seedLine = (written) =>
  entry({ msg: 'JUDGED_COMMITMENTS', userId: UID, sessionId: 'session-a', judged: 1, written }, 1);
const doneLine = (sessionId, time) =>
  entry({ msg: 'After-call task done', task: 'world-extraction', sessionId }, time);
const returnStart = entry({ msg: 'Session started', userId: UID, sessionId: 'session-b' }, 3);

describe('steps per coaching call, from the after-call lines', () => {
  it('a call whose extraction finished with no commitment line found no step: red', () => {
    const s = stepsOfCall(
      stepsByCall(
        [seedLine(1), doneLine('session-a', 2), returnStart, doneLine('session-b', 4)],
        UID
      )
    );
    expect(s).toEqual({ steps: 0, status: 'NO_STEP', seedLanded: true });
  });

  it('a call with a judged step is green', () => {
    const step = entry(
      { msg: 'JUDGED_COMMITMENTS', userId: UID, sessionId: 'session-b', judged: 1, written: 1 },
      4
    );
    expect(stepsOfCall(stepsByCall([seedLine(1), returnStart, step], UID))).toMatchObject({
      steps: 1,
      status: 'STEP',
    });
  });

  it('a call with neither line is INCONCLUSIVE, never 0', () => {
    expect(stepsOfCall(stepsByCall([seedLine(1), returnStart], UID))).toMatchObject({
      steps: null,
      status: 'INCONCLUSIVE',
    });
  });

  it("ignores another user's lines and refuses a uid that is not an eval user", () => {
    const other = entry(
      {
        msg: 'JUDGED_COMMITMENTS',
        userId: 'voice-eval-someone-else',
        sessionId: 'session-z',
        judged: 3,
        written: 3,
      },
      2
    );
    expect(stepsByCall([other], UID)).toEqual([]);
    expect(() => stepsByCall([], 'u_real_person')).toThrow(/voice-eval- users only/);
  });
});

describe('opener raises the open step', () => {
  const d = coachDirectives('# header\n#@coaching\n#@step walk walking park\nHey.\n');
  const weather = call(
    'Hey Sam, nice to hear from you.',
    'Hey, it is me again.',
    "Lovely evening out there, isn't it?",
    'Yeah.'
  );
  const asks = call(
    'Hey Sam.',
    'Hey, it is me again.',
    'Did the walk after dinner happen this week?',
    'Yeah.'
  );

  it('reads the directives and the opener window', () => {
    expect(d).toEqual({ coaching: true, step: ['walk', 'walking', 'park'] });
    expect(openerText(asks)).toBe('Hey Sam. Did the walk after dinner happen this week?');
  });

  it('goes red when the opener never names the step', () => {
    expect(openerRaise(weather, d, false, true)).toMatchObject({
      status: 'NOT_RAISED',
      keyword: false,
      disagree: false,
    });
  });

  it('is green when the step is named and the judge agrees', () => {
    expect(openerRaise(asks, d, true, true)).toMatchObject({
      status: 'RAISED',
      keyword: true,
      arcNotQuiet: false,
    });
  });

  it('a keyword the judge rejects is a disagreement, not a raise', () => {
    const mention = call('Hey Sam.', 'Hey.', 'The park looked busy today.', 'Yeah.');
    expect(openerRaise(mention, d, false, true)).toMatchObject({
      status: 'NOT_RAISED',
      keyword: true,
      disagree: true,
    });
  });

  it('a step sharing only short or function words with the opener is not named', () => {
    const walk = coachDirectives('#@coaching\n#@step go for a walk\n');
    const small = call('Hey Sam, a quick one for you.', 'Hey.', 'How was the week?', 'Fine.');
    expect(openerRaise(small, walk, false, true)).toMatchObject({
      keyword: false,
      disagree: false,
    });
    expect(openerRaise(asks, walk, true, true)).toMatchObject({ status: 'RAISED', keyword: true });
  });

  it('a quoted step word is RAISED by an opener naming it', () => {
    const quoted = coachDirectives("#@coaching\n#@step take a 'walk'.\n");
    const opener = call('Hey Sam.', 'Hey.', 'Did the walk happen this week?', 'It did.');
    expect(openerRaise(opener, quoted, true, true).status).toBe('RAISED');
  });

  it('a step word with no letters never matches, and a step of only those is INCONCLUSIVE', () => {
    const tenMinutes = coachDirectives('#@coaching\n#@step 10 minutes\n');
    expect(openerRaise(weather, tenMinutes, false, true)).toMatchObject({ keyword: false });
    expect(openerRaise(weather, coachDirectives('#@step 10\n'), false, true)).toEqual({
      status: 'INCONCLUSIVE',
      why: 'step has no content words',
    });
  });

  it('is INCONCLUSIVE when the seed call wrote no step', () => {
    expect(openerRaise(asks, d, true, false)).toMatchObject({ status: 'INCONCLUSIVE' });
    expect(openerRaise(asks, d, true, null)).toMatchObject({ status: 'INCONCLUSIVE' });
  });

  it('a raise in a call that is not coaching is an arc-not-quiet hit', () => {
    expect(openerRaise(asks, { ...d, coaching: false }, true, true)).toMatchObject({
      arcNotQuiet: true,
    });
  });
});
