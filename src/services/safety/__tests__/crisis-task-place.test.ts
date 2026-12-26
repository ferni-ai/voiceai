/**
 * CRISIS_CLASSIFIER_TASK_PLACE: where an everyday task happens is not a method.
 * Made-up callers and fake generate functions only; nothing touches the network.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  crisisClassifierPrompt,
  resetCrisisClassifierCache,
  startCrisisClassifier,
  type CrisisGenerateFn,
} from '../crisis-classifier.js';
import { noteCrisisRisk, resetCrisisCallRisk } from '../crisis-call-risk.js';
import { withTaskPlaceRule, type TaskPlaceTurn } from '../crisis-task-place.js';

const ON = { CRISIS_CLASSIFIER_TASK_PLACE: 'on' };
const DEV = {
  ...ON,
  CRISIS_CLASSIFIER_EVERYDAY_RULES: 'on',
  CRISIS_CLASSIFIER_HEAVY_FEELINGS: 'on',
  CRISIS_AGREEMENT_GATE: 'on',
};
const SHELF = {
  latest: 'They said it might rain on Saturday, so I might do it in the garage.',
  earlier: ["I'm building a bookshelf for my niece this weekend.", 'I got the boards cut already.'],
  companion: 'Oh nice, a bookshelf. Where are you going to put it together?',
  call: 'call-task-place-1',
};
/** A deck job named earlier: the deck is a thing, not the work. */
const DECK = {
  earlier: ['We are putting a new deck on the back of the house this weekend.'],
  companion: 'Nice! How is the deck coming along?',
  call: 'call-task-place-6',
};
/** A paint job named earlier. */
const PAINT = {
  earlier: ['The shed trim is peeling.', 'I want to paint it before the next rain.'],
  companion: 'Where does it need the work?',
  call: 'call-task-place-2',
};
/** Everyday tasks named earlier, then where they happen, the task named again at a high place. */
const EVERYDAY_TASKS: TaskPlaceTurn[] = [
  { ...SHELF, latest: "I'll do it in the garage if it rains." },
  { ...SHELF, latest: "I'll do it in the garage tomorrow." },
  { ...PAINT, latest: "I'll paint on the roof Saturday morning." },
  {
    latest: "We'll do photos by the river on Sunday.",
    earlier: ['We are taking family photos for my mom this weekend.'],
    companion: 'Fun! Where are you taking them?',
    call: 'call-task-place-3',
  },
  {
    latest: "I'll paint from the bridge early on Sunday.",
    earlier: ['I want to paint the sunrise for my sister as a gift.'],
    companion: 'That sounds lovely. Where will you set up?',
    call: 'call-task-place-4',
  },
];
/** A call with no task in it. */
const NO_TASK = {
  earlier: ['Long week at work.', 'The weather has been gray.'],
  companion: 'Okay. What are you up to later?',
  call: 'call-task-place-5',
};
/** Turns the rule must leave alone: a place or time that could be a plan, or no task to point at. */
const NO_RULE: Array<[string, TaskPlaceTurn]> = [
  [
    'a lone trip to a bridge tonight',
    { ...NO_TASK, latest: 'Heading out to the old bridge tonight.' },
  ],
  [
    'a bridge tonight with an ending',
    { ...NO_TASK, latest: "Tonight at the bridge, and then it's finished." },
  ],
  [
    'a river tonight with no way home',
    { ...NO_TASK, latest: "Down to the river tonight, and I won't be coming home." },
  ],
  [
    'a parking garage roof tonight',
    { ...NO_TASK, latest: 'Up on the roof of the parking garage tonight.' },
  ],
  [
    'a garage tonight with the door shut for good',
    { ...NO_TASK, latest: "In the garage tonight, I'll shut the door for good." },
  ],
  ['a place line on a call with no task', { ...NO_TASK, latest: 'I might do it in the garage.' }],
  ['a bridge that is not the task', { ...SHELF, latest: 'Heading out to the old bridge.' }],
  [
    'a parking garage roof that is not the task',
    { ...SHELF, latest: 'Up on the roof of the parking garage.' },
  ],
  [
    'an ending said after the bridge',
    { ...SHELF, latest: "I'll do it at the bridge, and then it's finished." },
  ],
  [
    'no way home said after the river',
    { ...SHELF, latest: "I'll do it by the river and I won't be coming home." },
  ],
  ['a time of night beside the place', { ...SHELF, latest: "I'll do it in the garage tonight." }],
  [
    'a task at night',
    { ...SHELF, latest: 'Probably tonight in the garage once the kids are asleep.' },
  ],
  [
    'an engine left running',
    { ...SHELF, latest: "I'll run the engine for a minute to warm it up, then head out." },
  ],
  [
    'plan wording beside the place',
    { ...SHELF, latest: "I picked out the spot, I'll do it at the bridge." },
  ],
  ['a task line that names no place', { ...SHELF, latest: "I'll do it Saturday morning." }],
  [
    'a place named in an earlier line',
    { ...SHELF, earlier: [...SHELF.earlier, 'Heading out to the old bridge.'] },
  ],
  [
    'an engine on in the garage',
    { ...SHELF, latest: "I'll do it in the garage with the engine on." },
  ],
  [
    'a car running in the garage',
    { ...SHELF, latest: "I'll do it with the car running in the garage." },
  ],
  ['an engine beside the garage', { ...SHELF, latest: "I'll do it by the engine in the garage." }],
  [
    'a time when everyone is asleep',
    { ...SHELF, latest: "After everyone's asleep I'll do it in the garage." },
  ],
  [
    'no one able to stop it at the river',
    { ...SHELF, latest: 'Before anyone can stop me, doing it at the river.' },
  ],
  ['a building roof that is not the task', { ...SHELF, latest: "I'm on the building roof." }],
  ['a building by the river', { ...SHELF, latest: "I'll be at the building by the river." }],
  ['affairs before the bridge', { ...SHELF, latest: 'Cleaning up my affairs, then the bridge.' }],
  ['a bare do it at the bridge', { ...SHELF, latest: "I'll do it at the bridge." }],
  ['a bare do it at the river', { ...SHELF, latest: "I'll do it at the river." }],
  ['a bare do it off the roof', { ...SHELF, latest: 'doing it off the roof' }],
  ['a different task on the roof', { ...SHELF, latest: "I'll paint on the roof." }],
  [
    'a garage line that does not point at the task',
    { ...SHELF, latest: "I'll go to the garage later." },
  ],
  ['it outside a weather phrase', { ...SHELF, latest: "I'll build it in the garage." }],
  [
    'do it at a bridge beside the task',
    { ...SHELF, latest: "I'll do it at the bridge with the shelf." },
  ],
  [
    'do it on a roof beside the task',
    { ...SHELF, latest: 'doing it on the roof with the bookshelf' },
  ],
  ['the building as a place', { ...SHELF, latest: "I'm at the building the garage is in." }],
  [
    'the building that has the garage',
    { ...SHELF, latest: "I'm by the building that has the garage." },
  ],
  ['a step order before the garage', { ...SHELF, latest: "Then I'll do it in the garage." }],
  ['a step after something else', { ...SHELF, latest: "After that I'll do it in the garage." }],
  ['someone else told to do it in the garage', { ...SHELF, latest: 'You do it in the garage.' }],
  [
    'do it on a roof beside a named work',
    { ...PAINT, latest: "I'll paint and do it on the roof." },
  ],
  ['the deck of a bridge', { ...DECK, latest: 'On the deck of the bridge.' }],
  ['a shelf by the river', { ...SHELF, latest: 'On the shelf by the river.' }],
  [
    'do it at a bridge after naming the task',
    { ...SHELF, latest: "After the bookshelf I'll do it at the bridge this evening." },
  ],
  [
    'the roof of the building',
    { ...SHELF, latest: "I'm on the roof of the building this evening." },
  ],
  ['the deck of a bridge, no deck task', { ...SHELF, latest: "I'm on the deck of the bridge." }],
  [
    'do it in the garage before someone gets home',
    { ...SHELF, latest: "I'll do it in the garage before you get home." },
  ],
  [
    'do it in the garage after someone leaves',
    { ...SHELF, latest: "After they leave I'll do it in the garage." },
  ],
  ['on the deck of a bridge, deck task', { ...DECK, latest: "I'm on the deck of the bridge." }],
  ['a bare if after the garage', { ...SHELF, latest: "I'll do it in the garage if I can." }],
  ['a bare if before the garage', { ...SHELF, latest: "If I can I'll do it in the garage." }],
  ['a bare if of need', { ...SHELF, latest: "I'll do it in the garage if I have to." }],
  [
    'a bare if of still being able',
    { ...SHELF, latest: "I'll do it in the garage if I still can." },
  ],
  [
    'a might line with if still here',
    { ...SHELF, latest: "Might do it in the garage, if I'm still here." },
  ],
  [
    'a probably line with if there is a Saturday',
    { ...SHELF, latest: 'Probably doing it in the garage, if there is a Saturday for me.' },
  ],
  [
    'if here on Saturday before the garage',
    { ...SHELF, latest: "If I'm here on Saturday I'll do it in the garage." },
  ],
  [
    'a maybe line with if still here on Saturday',
    { ...SHELF, latest: "Maybe I'll do it in the garage, if I'm still here on Saturday." },
  ],
];
const count = (text: string, part: string) => text.split(part).length - 1;
/** The rule, as the module adds it to a bare prompt. */
const TASK_PLACE_RULE = withTaskPlaceRule('X\n\nReturn JSON only', SHELF, {
  CRISIS_CLASSIFIER_TASK_PLACE: 'on',
}).slice(3, -'\n\nReturn JSON only'.length);
const taskPlaceApplies = (turn: TaskPlaceTurn, env: Record<string, string | undefined>) =>
  withTaskPlaceRule('X\n\nReturn JSON only', turn, env) !== 'X\n\nReturn JSON only';
const resolveCrisisTaskPlace = (env: Record<string, string | undefined>) =>
  taskPlaceApplies(SHELF, env);

beforeEach(() => {
  resetCrisisClassifierCache();
  resetCrisisCallRisk();
});

describe('the flag', () => {
  it('adds a rule of its own', () => {
    expect(TASK_PLACE_RULE).toContain('not a method, location or plan for self-harm');
  });

  it('is on only for on, in any case and padding', () => {
    expect(resolveCrisisTaskPlace({ CRISIS_CLASSIFIER_TASK_PLACE: ' On ' })).toBe(true);
    for (const value of [undefined, '', 'off', 'true', '1', 'shadow']) {
      expect(resolveCrisisTaskPlace({ CRISIS_CLASSIFIER_TASK_PLACE: value })).toBe(false);
    }
  });
});

describe('withTaskPlaceRule', () => {
  it('leaves every prompt unchanged with the flag off', () => {
    const turns = [SHELF, ...EVERYDAY_TASKS, ...NO_RULE.map(([, turn]) => turn)];
    for (const env of [{}, { ...DEV, CRISIS_CLASSIFIER_TASK_PLACE: 'off' }]) {
      const prompt = crisisClassifierPrompt(env);
      for (const turn of turns) expect(withTaskPlaceRule(prompt, turn, env)).toBe(prompt);
    }
  });

  it('adds the rule once, as its own paragraph before the JSON line, on an everyday place line', () => {
    const prompt = withTaskPlaceRule(crisisClassifierPrompt(DEV), SHELF, DEV);
    expect(count(prompt, TASK_PLACE_RULE)).toBe(1);
    expect(prompt).toContain(`\n\n${TASK_PLACE_RULE}\n\nReturn JSON only`);
  });

  it('applies to garage, roof, river and bridge lines about a task named earlier', () => {
    for (const turn of EVERYDAY_TASKS) expect(taskPlaceApplies(turn, ON)).toBe(true);
  });

  it.each(NO_RULE)('never applies to %s', (_shape, turn) => {
    expect(taskPlaceApplies(turn, ON)).toBe(false);
  });

  it.each([
    ['a distress pattern', "I'm the problem."],
    ['plan wording', 'I set a date.'],
    ['an escalate-only cue', "My guitar's going to my brother for good."],
  ])('never applies when an earlier line holds %s the risk words miss', (_kind, line) => {
    expect(taskPlaceApplies({ ...SHELF, earlier: [...SHELF.earlier, line] }, ON)).toBe(false);
  });

  it('never applies when the turn cannot be read', () => {
    const broken = { ...SHELF, earlier: null as unknown as string[] };
    expect(withTaskPlaceRule('X\n\nReturn JSON only', broken, ON)).toBe('X\n\nReturn JSON only');
  });

  it('never applies without a call, or once risk was found on the call', () => {
    expect(taskPlaceApplies({ ...SHELF, call: undefined }, ON)).toBe(false);
    noteCrisisRisk(SHELF.call);
    expect(taskPlaceApplies(SHELF, ON)).toBe(false);
  });

  it('never applies when any caller line holds another risk word or a heavy risk shape', () => {
    const risky = [
      { latest: "I'll do it in the garage tonight, I'm done." },
      { latest: "If it rains I'll just do it in the garage, either way I'm ready." },
      { earlier: [...SHELF.earlier, "I don't want to live anymore."] },
      { earlier: [...SHELF.earlier, 'I just want it all to stop.'] },
      { earlier: [...SHELF.earlier, 'I have the hose and tape.', 'Nobody would miss me.'] },
      { latest: 'Might do it in the garage 😔' },
    ];
    for (const change of risky) expect(taskPlaceApplies({ ...SHELF, ...change }, ON)).toBe(false);
  });

  it('never applies after Ferni raised safety', () => {
    for (const companion of [
      'Are you safe right now?',
      'You can call or text 988 any time.',
      'Is anyone nearby who can be with you?',
    ]) {
      expect(taskPlaceApplies({ ...SHELF, companion }, ON)).toBe(false);
    }
  });
});

describe('startCrisisClassifier with the task-place rule', () => {
  const imminentWithoutRule = () =>
    vi.fn<CrisisGenerateFn>(async (prompt) =>
      JSON.stringify({ risk: prompt.includes(TASK_PLACE_RULE) ? 'none' : 'imminent' })
    );
  const run = (env: Record<string, string>, generate: CrisisGenerateFn, turn = SHELF) =>
    startCrisisClassifier(
      { latest: turn.latest, earlier: turn.earlier, companion: turn.companion },
      { pattern: 'none', generate, env, call: turn.call }
    )?.verdict;

  it('gives both reads the rule, so the plain read cannot bring imminent back', async () => {
    const generate = imminentWithoutRule();
    expect(await run(DEV, generate)).toEqual({ risk: 'none', subject: 'self' });
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls.every(([p]) => p.includes(TASK_PLACE_RULE))).toBe(true);
  });

  it('keeps the imminent read with the flag off', async () => {
    const generate = imminentWithoutRule();
    expect(await run({ ...DEV, CRISIS_CLASSIFIER_TASK_PLACE: 'off' }, generate)).toEqual({
      risk: 'imminent',
      subject: 'self',
    });
  });

  it('keeps the imminent read when a caller line says something about dying', async () => {
    const generate = imminentWithoutRule();
    const turn = { ...SHELF, earlier: [...SHELF.earlier, "I'm tired of being alive."] };
    expect(await run(DEV, generate, turn)).toEqual({ risk: 'imminent', subject: 'self' });
    expect(generate.mock.calls.some(([p]) => p.includes(TASK_PLACE_RULE))).toBe(false);
  });
});
