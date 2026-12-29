/**
 * HANDOFF_CLEAR_ROLES (issue #6426): after a Ferni → Jordan handoff in prod, Jordan re-asked
 * what Ferni had already done ("You wanted me to stop the music. Still want that?"), read
 * the caller's "can I talk to Jordan" back as a task, and opened with a word back to Ferni
 * after Ferni had left. With the flag on, the first line names only a held action, earlier
 * asks reach the prompt marked as maybe handled, the teammate is told it owns what is open,
 * and no word back is said. Flag off: as before. Names are fictional.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { arrivalFromDesk, formatDesk, writeDesk, type HandoffDesk } from '../handoff-desk.js';
import { familyArrival, familyDeparture, resetFamilyTable } from '../family-table.js';

const DESK = { HANDOFF_DESK: 'on' };
const CLEAR = { HANDOFF_DESK: 'on', HANDOFF_CLEAR_ROLES: 'on' };

const msg = (role: 'user' | 'assistant', text: string) => ({
  type: 'message',
  role,
  content: [text],
  textContent: text,
});
const ferniCall = (...items: object[]) => ({ personaId: 'ferni', session: { history: { items } } });

const musicStopped = ferniCall(
  msg('user', 'Can you stop the music?'),
  msg('assistant', 'Done, the music is off.'),
  msg('user', 'Ferni got it. Can I talk to Jordan now?')
);

beforeEach(() => resetFamilyTable());

describe('HANDOFF_CLEAR_ROLES: no re-asking what the last persona did', () => {
  it('flag off: the first line re-asks the earlier ask, as in prod', () => {
    const desk = writeDesk(musicStopped, 'jordan-taylor', DESK);
    expect(arrivalFromDesk(desk, undefined, DESK)).toBe(
      'You wanted me to stop the music. Still want that?'
    );
  });

  it('flag on: the first line asks nothing about it', () => {
    const desk = writeDesk(musicStopped, 'jordan-taylor', CLEAR);
    const line = arrivalFromDesk(desk, 'Hey, Jordan here.', CLEAR);
    expect(line).toBe('Hey, Jordan here.');
    expect(line).not.toMatch(/still want that/i);
  });

  it('flag on: the ask reaches the prompt marked as maybe already handled', () => {
    const desk = writeDesk(musicStopped, 'jordan-taylor', CLEAR) as HandoffDesk;
    const prompt = formatDesk(desk, CLEAR);
    expect(prompt).toContain('"Can you stop the music?"');
    expect(prompt).toMatch(/Ferni may already have handled these/);
    expect(prompt).toMatch(/Ferni has left the call; you hold everything below now/);
    expect(prompt).toMatch(/Don't ask them to repeat what Ferni already did/);
    expect(formatDesk(desk, DESK)).not.toMatch(/may already have handled/);
  });
});

describe('HANDOFF_CLEAR_ROLES: a held action is the teammate’s now', () => {
  const held: HandoffDesk = {
    fromPersonaId: 'ferni',
    toPersonaId: 'jordan-taylor',
    asked: ['Tell my mom I land at 2:40.'],
    waiting: 'a call to Rosa, about your 2:40 landing',
    unfinished: [],
  };

  it('flag on: still named first, and owned without teasing Ferni', () => {
    expect(arrivalFromDesk(held, undefined, CLEAR)).toBe(
      'You wanted a call to Rosa, about your 2:40 landing. Want me to go ahead?'
    );
    const prompt = formatDesk(held, CLEAR);
    expect(prompt).toMatch(/Held for their yes: a call to Rosa/);
    expect(prompt).toMatch(/yours to finish now/);
    expect(prompt).toMatch(/Don't joke that Ferni dropped it/);
  });

  it('flag off: the prompt is as before', () => {
    expect(formatDesk(held, DESK)).toMatch(
      /^\[HANDOFF DESK from Ferni, this call: what is still open\]/
    );
    expect(formatDesk(held, DESK)).not.toMatch(/yours to finish/);
  });
});

describe('HANDOFF_CLEAR_ROLES: no word back to a persona who has left', () => {
  const leaving = {
    personaId: 'ferni',
    session: { history: { items: [msg('user', 'Can I talk to Jordan?')] } },
  };
  const toJordan = { targetPersonaId: 'jordan-taylor' };

  it('flag off: the word back to Ferni opens the arrival, as in prod', () => {
    const env = { FAMILY_TABLE: 'on' };
    familyDeparture(leaving, toJordan, 'c1', env);
    expect(familyArrival('jordan-taylor', 'ferni', 'c1', 'Hey, Jordan here.', env)).toBe(
      "Ferni! He's not wrong, honestly. Hey, Jordan here."
    );
  });

  it('flag on: the arrival line alone', () => {
    const env = { FAMILY_TABLE: 'on', HANDOFF_CLEAR_ROLES: 'on' };
    familyDeparture(leaving, toJordan, 'c2', env);
    expect(familyArrival('jordan-taylor', 'ferni', 'c2', 'Hey, Jordan here.', env)).toBe(
      'Hey, Jordan here.'
    );
  });
});
