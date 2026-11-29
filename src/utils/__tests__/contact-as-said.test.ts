/**
 * CONTACT_NAME_AS_SAID (#4471): the person Ferni phones for a user is said the way
 * people do. To them: by name, else asked ("Hi, is this Sam's mom?"), never "Hi my
 * mom!". To the user: "your mom", never "my mom" echoed back. Off: as given.
 * Fictional people only (Sam is the user, Linda the person called).
 */
import { describe, expect, it } from 'vitest';
import { calleeWords, inOwnerWords, startingInOwnerWords } from '../contact-as-said.js';

const ON = { CONTACT_NAME_AS_SAID: 'on' };
const OFF = { CONTACT_NAME_AS_SAID: 'off' };

describe('calleeWords: the person on the line', () => {
  it('off: undefined, so every caller keeps main words', () => {
    expect(calleeWords('my mom', 'Sam', true, OFF)).toBeUndefined();
    expect(calleeWords('Linda Lee', 'Sam', true, {})).toBeUndefined();
  });

  it('a contact saved only as who they are to Sam is asked for, never greeted by it', () => {
    for (const saved of ['my mom', 'Mom', 'MOM', 'my landlord', "Sam's mom", "sam's MOM"]) {
      const words = calleeWords(saved, 'Sam', true, ON);
      expect(words?.name, saved).toBeUndefined();
      expect(words?.hello, saved).toMatch(/^Hi, is this Sam's (mom|landlord)\?$/);
      expect(words?.called, saved).toMatch(/^Sam's (mom|landlord)$/);
    }
  });

  it('a name is said: the first name on a personal call, the whole name on any other', () => {
    expect(calleeWords('Linda Lee', 'Sam', true, ON)).toEqual({
      name: 'Linda',
      called: 'Linda Lee',
      hello: 'Hi Linda!',
    });
    expect(calleeWords('Mom (Linda)', 'Sam', true, ON)?.hello).toBe('Hi Linda!');
    expect(calleeWords("Sam's mom (Linda)", 'Sam', true, ON)?.hello).toBe('Hi Linda!');
    expect(calleeWords('Dr. Linda Park', 'Sam', false, ON)?.name).toBe('Dr. Linda Park');
  });

  it('someone else\'s relative is asked for by who they are, never greeted "Hi Jake\'s!"', () => {
    for (const [saved, whose] of [
      ["Jake's mom", "Jake's mom"],
      ["Linda's husband", "Linda's husband"],
      ["Priya's son", "Priya's son"],
    ]) {
      const words = calleeWords(saved, 'Sam', true, ON);
      expect(words, saved).toEqual({ called: whose, hello: `Hi, is this ${whose}?` });
    }
    expect(calleeWords("Jake's mom (Carol)", 'Sam', true, ON)).toEqual({
      name: 'Carol',
      called: 'Carol',
      hello: 'Hi Carol!',
    });
  });

  it('a possessive with no relation word reads as before', () => {
    expect(calleeWords("Jake's plumber", 'Sam', false, ON)?.hello).toBe("Hi Jake's plumber!");
    expect(calleeWords("Jake's", 'Sam', false, ON)?.hello).toBe("Hi Jake's!");
  });

  it('a placeholder is neither greeted nor thanked by name', () => {
    expect(calleeWords('Unknown', 'Sam', true, ON)).toEqual({ called: 'Unknown', hello: 'Hi!' });
  });
});

describe('inOwnerWords: the person, as the user hears them', () => {
  it('says a relation in the user words, "your mom", and leaves a name alone', () => {
    expect(inOwnerWords('my mom', ON)).toBe('your mom');
    expect(inOwnerWords('Mom', ON)).toBe('your mom');
    expect(inOwnerWords('Mom (Linda)', ON)).toBe('your mom');
    expect(inOwnerWords('my landlord', ON)).toBe('your landlord');
    expect(inOwnerWords('Linda Lee', ON)).toBe('Linda Lee');
  });

  it('"Sam\'s mom" is "your mom" to Sam; anyone else\'s mom stays as saved', () => {
    expect(inOwnerWords("Sam's mom", OFF, 'Sam')).toBe("Sam's mom"); // off: as saved
    expect(inOwnerWords("Sam's mom", ON, 'Sam')).toBe('your mom');
    expect(inOwnerWords("Sam's mom (Linda)", ON, 'Sam')).toBe('your mom');
    expect(startingInOwnerWords("Sam's mom", ON, 'Sam')).toBe('Your mom');
    expect(inOwnerWords("Jake's mom", ON, 'Sam')).toBe("Jake's mom");
    expect(inOwnerWords("Jake's mom", ON, 'Jake')).toBe('your mom');
    expect(inOwnerWords("Sam's mom", ON)).toBe("Sam's mom"); // no requester: as saved
  });

  it('saying it twice changes nothing, so any report line may run it again', () => {
    for (const saved of ['my mom', 'Mom', 'Linda', 'Unknown', 'them']) {
      const once = inOwnerWords(saved, ON);
      expect(inOwnerWords(once, ON), saved).toBe(once);
    }
  });

  it('starts a sentence with a capital only when on', () => {
    expect(startingInOwnerWords('my mom', ON)).toBe('Your mom');
    expect(startingInOwnerWords('Linda', ON)).toBe('Linda');
    expect(startingInOwnerWords('my mom', OFF)).toBe('my mom');
  });

  it('off: exactly as given', () => {
    for (const saved of ['my mom', 'Mom', ' Linda ', 'Unknown']) {
      expect(inOwnerWords(saved, OFF)).toBe(saved);
      expect(inOwnerWords(saved, {})).toBe(saved);
    }
  });
});
