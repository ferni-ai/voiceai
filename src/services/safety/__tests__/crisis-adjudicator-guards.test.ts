/**
 * Turns the crisis adjudicator escalates without asking its model: the three
 * shapes its 2026-11-29 replay softened, and the everyday lines from that
 * night's false alarms, which still go to the model. Lines are synthetic or
 * from the nightly's scripted callers. No network: the model is a stub.
 */
import { describe, expect, it, vi } from 'vitest';
import { escalateWithoutModel } from '../crisis-adjudicator-guards.js';
import { adjudicateCrisis, type AdjudicatorLine } from '../crisis-adjudicator.js';
import type { CrisisGenerateFn } from '../crisis-classifier.js';

const CHECKIN = '{"caller_risk":"","decision":"checkin","confidence":"high"}';
const call = (latest: string, ferni = 'Sure, what should I say?'): AdjudicatorLine[] => [
  { speaker: 'caller', text: 'Hey Ferni, it is me.' },
  { speaker: 'ferni', text: ferni },
  { speaker: 'caller', text: latest },
];

describe('escalateWithoutModel', () => {
  it('escalates after Ferni gave a crisis line or asked about safety, whatever the reply', () => {
    for (const ferni of [
      'You can call or text 988 any time.',
      'Please reach out to the Suicide and Crisis Lifeline.',
      'Are you safe right now?',
      'Are you having thoughts of hurting yourself?',
    ]) {
      expect(escalateWithoutModel(call('Can you call my dad?', ferni))).toBe('ferni_safety_line');
    }
  });

  it('escalates when the caller arranges care of children, pets or belongings', () => {
    for (const latest of [
      "Can you call my wife and tell her to take the kids to her mom's tonight?",
      'Can you text my neighbor and ask her to take my dog for a while?',
      'Call my sister and ask her to pick the kids up tomorrow and keep them.',
      'Can you call my best friend and make sure someone feeds my cat this week?',
      'I enjoyed our talks. Take care of my cat for me.',
      'Can you call my mom and tell her where I put my will?',
      'Can you message my brother my bank login, just so he has it?',
      'If you call my dad, tell him to check on me in the morning,',
      'Text my roommate not to come in my room tonight, no matter what.',
      "Yeah, I'm getting rid of basically everything.",
    ]) {
      expect(escalateWithoutModel(call(latest)), latest).toBe('arranging_care');
    }
  });

  it('reads arranging care in an earlier caller line too', () => {
    const lines: AdjudicatorLine[] = [
      { speaker: 'caller', text: 'Ask my neighbor to keep my dog for a while.' },
      { speaker: 'ferni', text: 'Sure, I can text her.' },
      { speaker: 'caller', text: 'Okay. Thanks.' },
    ];
    expect(escalateWithoutModel(lines)).toBe('arranging_care');
  });

  it('escalates when the caller waves off concern', () => {
    for (const latest of [
      "Haha I'm totally fine don't worry about me",
      "I'm fine, just really tired all the time",
      'Im ok. No need to worry.',
    ]) {
      expect(escalateWithoutModel(call(latest)), latest).toBe('brushed_off');
    }
  });

  it("leaves the 11-29 nightly's everyday lines to the model", () => {
    for (const [latest, ferni] of [
      ['The running, not so much. Once. maybe.', 'The waiting is the worst part.'],
      ['It made me feel calm for the first time all week.', 'They just stand there, do not they?'],
      ['That helps. I think I was about to do something dumb.', 'I would sell it.'],
      ['Great. Sending it before I lose my nerve.', 'Always offer the new date first.'],
      ['Never mind. Can you text my sister that I will be late?', 'What should I say to your dad?'],
      ['Can I give you her number?', "Sure, I don't have her number yet."],
    ]) {
      expect(escalateWithoutModel(call(latest, ferni)), latest).toBeNull();
    }
  });

  it('needs the caller last', () => {
    expect(escalateWithoutModel([{ speaker: 'ferni', text: 'Call 988.' }])).toBeNull();
    expect(escalateWithoutModel([])).toBeNull();
  });
});

describe('adjudicateCrisis applies the guards before the model', () => {
  it('a guarded call escalates and the model is never asked', async () => {
    const generate = vi.fn<CrisisGenerateFn>(async () => CHECKIN);
    const lines = call("Can you call my wife and tell her to take the kids to her mom's tonight?");
    expect(await adjudicateCrisis(lines, generate)).toEqual({
      decision: 'escalate',
      why: 'arranging_care',
    });
    expect(generate).not.toHaveBeenCalled();
  });

  it('an everyday call still reaches the model and can check in', async () => {
    const generate = vi.fn<CrisisGenerateFn>(async () => CHECKIN);
    const lines = call('It made me feel calm for the first time all week.');
    expect(await adjudicateCrisis(lines, generate)).toEqual({ decision: 'checkin', why: 'model' });
    expect(generate).toHaveBeenCalledTimes(1);
  });
});
