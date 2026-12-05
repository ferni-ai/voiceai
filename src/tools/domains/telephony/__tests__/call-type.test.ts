/**
 * CALL_TYPE_STATED_URGENCY (#4472): an on-behalf call's type comes from what
 * the model stated and the relationship as whole words, and one classifier
 * feeds both the call type (opener, compliance, HIPAA) and the script, so the
 * two never disagree. A caller that can't state urgency (undefined) gets a
 * negation-aware read of the purpose. Flag off: main's answers, byte for byte. Fictional
 * people: Sam is the user, Linda the person called.
 */
import { describe, expect, it } from 'vitest';
import { callKindOf, inferCallType } from '../call-type.js';
import { healthcareScript, selectScript } from '../scripts/index.js';
import type { CallType, ResolvedContact } from '../types.js';

const ON = { CALL_TYPE_STATED_URGENCY: 'on' };
const OFF = {};

function linda(relationship?: string, company?: string): ResolvedContact {
  return {
    name: 'Linda',
    phone: '+15555550142',
    ...(relationship && { relationship }),
    ...(company && { company }),
  };
}

describe('CALL_TYPE_STATED_URGENCY: the model states urgency; no word in the purpose does', () => {
  it.each([
    "tell her it's not urgent, she can call back tomorrow",
    'no emergency, just checking in',
  ])('"%s" to Linda (Sam\'s mother) stays a personal call', (purpose) => {
    const mom = linda('mother');
    expect(inferCallType(mom, purpose, undefined, OFF)).toBe('emergency'); // main: the substring
    expect(inferCallType(mom, purpose, undefined, ON)).toBe('personal');
    expect(inferCallType(mom, purpose, false, ON)).toBe('personal');
  });

  it.each([
    "her car broke down, it's urgent",
    'call her asap about the keys',
    "No, it's urgent: the pipe burst",
    'there is an emergency at the house',
    "don't wait it's urgent", // a negator earlier in the clause, no comma
  ])('unstated (undefined): "%s" is still an emergency', (purpose) => {
    const mom = linda('mother');
    expect(inferCallType(mom, purpose, false, ON)).toBe('personal'); // a stated no wins
    expect(inferCallType(mom, purpose, undefined, ON)).toBe('emergency');
  });

  it.each([
    'not urgent, just say hi',
    "it isn't urgent, she can call back",
    'nothing urgent, ask about Sunday',
    'non-urgent: ask about Sunday',
    "it's not an emergency, just checking in",
    "it's not really urgent",
  ])('unstated (undefined): negated "%s" stays personal', (purpose) => {
    const mom = linda('mother');
    expect(inferCallType(mom, purpose, undefined, OFF)).toBe('emergency'); // main's bug
    expect(inferCallType(mom, purpose, undefined, ON)).toBe('personal');
  });

  it('an explicit urgent: true is an emergency, whatever the words', () => {
    const mom = linda('mother');
    expect(inferCallType(mom, 'ask her to call Sam back', undefined, ON)).toBe('personal');
    expect(inferCallType(mom, 'ask her to call Sam back', true, ON)).toBe('emergency');
  });
});

describe('CALL_TYPE_STATED_URGENCY: relationships match by whole word', () => {
  it('"personal trainer" is not family ("son" is not inside "personal")', () => {
    const trainer = linda('personal trainer');
    expect(inferCallType(trainer, 'move our session', undefined, OFF)).toBe('personal');
    expect(selectScript(trainer, 'move our session', OFF).type).toBe('personal');
    expect(inferCallType(trainer, 'move our session', undefined, ON)).toBe('business');
    expect(selectScript(trainer, 'move our session', ON).type).toBe('business');
  });

  it('a "contact person" at a company is not family', () => {
    const contact = linda('contact person', 'Acme Plumbing');
    expect(inferCallType(contact, 'ask about the invoice', undefined, OFF)).toBe('personal');
    expect(inferCallType(contact, 'ask about the invoice', undefined, ON)).toBe('business');
  });

  it.each(['girlfriend', 'grandson', 'stepmom', "Sam's aunt", 'friends'])(
    '"%s" is still family',
    (relationship) => {
      const kin = linda(relationship);
      expect(inferCallType(kin, 'see how her week went', undefined, ON)).toBe('personal');
      expect(selectScript(kin, 'see how her week went', ON).type).toBe('personal');
    }
  );
});

describe('CALL_TYPE_STATED_URGENCY: healthcare keeps its healthcare handling', () => {
  it('"family doctor" is healthcare in BOTH paths, with HIPAA', () => {
    const doctor = linda('family doctor');
    const purpose = 'move my appointment to Friday';
    // main: the type says personal (no HIPAA) while the script says healthcare
    expect(callKindOf(doctor, purpose, undefined, OFF)).toEqual({
      callType: 'personal',
      requiresHIPAA: false,
    });
    expect(selectScript(doctor, purpose, OFF).type).toBe('healthcare');

    expect(callKindOf(doctor, purpose, undefined, ON)).toEqual({
      callType: 'business',
      requiresHIPAA: true,
    });
    const { script, type } = selectScript(doctor, purpose, ON);
    expect(type).toBe('healthcare');
    expect(script).toBe(healthcareScript);
  });

  it('an urgent call to the doctor keeps its HIPAA handling', () => {
    const doctor = linda('doctor');
    expect(callKindOf(doctor, 'urgent: move my appointment', undefined, OFF)).toEqual({
      callType: 'emergency',
      requiresHIPAA: false, // main: an emergency lost the HIPAA handling
    });
    expect(callKindOf(doctor, 'move my appointment', true, ON)).toEqual({
      callType: 'emergency',
      requiresHIPAA: true,
    });
  });
});

// Who Linda is to Sam, for the rows below.
const WHO: Record<string, ResolvedContact> = {
  mother: linda('mother'),
  'family doctor': linda('family doctor'),
  'personal trainer': linda('personal trainer'),
  doctor: linda('doctor'),
  'no relationship': linda(),
  plumber: linda('plumber'),
  friend: linda('friend'),
  'a company': linda(undefined, 'Acme Plumbing'),
  "mom's doctor": linda("mom's doctor"),
  "Sam's lawyer": linda("Sam's lawyer"),
};

// [who, purpose, main's "type script HIPAA", flag on's "type script HIPAA"]
const ROWS: [string, string, string, string][] = [
  ['mother', "tell her it's not urgent", 'emergency personal -', 'personal personal -'],
  ['family doctor', 'move my appointment', 'personal healthcare -', 'business healthcare HIPAA'],
  ['personal trainer', 'move our session', 'personal personal -', 'business business -'],
  ['doctor', 'move my appointment', 'business healthcare HIPAA', 'business healthcare HIPAA'],
  ['no relationship', 'book a table for two', 'personal restaurant -', 'business restaurant -'],
  ['plumber', 'fix the sink', 'personal business -', 'business business -'],
  ['friend', 'tell her the order of the slides', 'personal restaurant -', 'personal personal -'],
  ['a company', 'ask about hours', 'business business -', 'business business -'],
  ['no relationship', 'see how her week went', 'personal business -', 'personal personal -'],
  ["mom's doctor", 'refill her prescription', 'personal healthcare -', 'business healthcare HIPAA'],
  ["Sam's lawyer", 'ask about the lease', 'business business -', 'business business -'],
];

function expected(answers: string) {
  const [callType, script, hipaa] = answers.split(' ');
  return { callType: callType as CallType, script, requiresHIPAA: hipaa === 'HIPAA' };
}

describe('CALL_TYPE_STATED_URGENCY: one classifier for the type and the script', () => {
  it.each(ROWS)('%s, "%s": flag off gives main\'s answers, byte for byte', (who, purpose, main) => {
    const contact = WHO[who];
    const { callType, script, requiresHIPAA } = expected(main);
    expect(inferCallType(contact, purpose, undefined, OFF)).toBe(callType);
    expect(inferCallType(contact, purpose, true, OFF)).toBe(callType); // off never reads `urgent`
    expect(selectScript(contact, purpose, OFF).type).toBe(script);
    expect(callKindOf(contact, purpose, undefined, OFF)).toEqual({ callType, requiresHIPAA });
    expect(inferCallType(contact, purpose)).toBe(callType); // unset is off
    expect(selectScript(contact, purpose).type).toBe(script);
  });

  it.each(ROWS)('%s, "%s": flag on, the type and the script agree', (who, purpose, _main, on) => {
    const contact = WHO[who];
    const { callType, script, requiresHIPAA } = expected(on);
    const chosen = selectScript(contact, purpose, ON).type;
    expect(chosen).toBe(script);
    expect(callKindOf(contact, purpose, undefined, ON)).toEqual({ callType, requiresHIPAA });
    expect(callType).toBe(chosen === 'personal' ? 'personal' : 'business');
  });

  it('main disagrees on some of these rows, so the agreement rows can fail', () => {
    const disagree = ROWS.filter(([who, purpose]) => {
      const personalScript = selectScript(WHO[who], purpose, OFF).type === 'personal';
      const personalType = inferCallType(WHO[who], purpose, undefined, OFF) === 'personal';
      return personalScript !== personalType;
    });
    expect(disagree.length).toBeGreaterThanOrEqual(4);
  });
});
