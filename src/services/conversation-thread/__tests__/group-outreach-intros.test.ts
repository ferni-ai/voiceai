/**
 * Group call intros name each persona from the shared persona table, so a roundtable id
 * (alex-comms, maya-habits, nayan-wisdom) reads as the person it means, and an id the table
 * doesn't know is shown as itself rather than as Ferni.
 */
import { describe, expect, it } from 'vitest';

import type { PersonaId } from '../../../personas/types.js';
import { generateGroupCallIntroductions } from '../group-outreach.js';

const id = (value: string): PersonaId => value as PersonaId;

describe('generateGroupCallIntroductions names', () => {
  it("opens with the lead's name when the lead is a roundtable id", () => {
    const intros = generateGroupCallIntroductions(
      [id('alex-comms'), id('ferni')],
      'your trip',
      id('alex-comms')
    );
    expect(intros.get(id('alex-comms'))).toBe(
      "Hey there! It's Alex. Ferni is here with me. We wanted to talk about your trip together."
    );
  });

  it('never names Ferni in a call Ferni is not on', () => {
    const roundtable = generateGroupCallIntroductions(
      [id('alex-comms'), id('peter-john')],
      'your trip',
      id('alex-comms')
    );
    expect(roundtable.get(id('alex-comms'))).toMatch(/^Hey there! It's Alex\. Peter is here/);
    expect([...roundtable.values()].join(' ')).not.toMatch(/Ferni/);

    const unknown = generateGroupCallIntroductions(
      [id('guest-x'), id('peter-john')],
      'your trip',
      id('guest-x')
    );
    expect([...unknown.values()].join(' ')).not.toMatch(/Ferni/);
  });

  it('gives roundtable and canonical ids the hello of the person they mean', () => {
    const intros = generateGroupCallIntroductions(
      [id('ferni'), id('alex-comms'), id('maya-habits'), id('nayan-wisdom'), id('nayan-patel')],
      'your goals',
      id('ferni')
    );
    expect(intros.get(id('alex-comms'))).toBe("Alex checking in. Let's figure this out together.");
    expect(intros.get(id('maya-habits'))).toBe('Hi! Maya here. Happy to help brainstorm.');
    expect(intros.get(id('nayan-wisdom'))).toBe("Nayan here. I'll offer some perspective.");
    expect(intros.get(id('nayan-patel'))).toBe("Nayan here. I'll offer some perspective.");
  });

  it('shows an id the persona table does not know as itself, never as Ferni', () => {
    const led = generateGroupCallIntroductions(
      [id('guest-x'), id('ferni')],
      'plans',
      id('guest-x')
    );
    expect(led.get(id('guest-x'))).toMatch(/^Hey there! It's guest-x\. Ferni is here with me\./);

    const joined = generateGroupCallIntroductions(
      [id('ferni'), id('guest-x')],
      'plans',
      id('ferni')
    );
    expect(joined.get(id('guest-x'))).toBe('guest-x here. Good to connect.');
    expect(joined.get(id('ferni'))).toMatch(/^Hey there! It's Ferni\. guest-x is here with me\./);
  });
});
