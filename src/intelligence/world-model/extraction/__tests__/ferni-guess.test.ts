/**
 * FACT_SWEEP_CALLER_SAID (#6216) on the after-call world facts: Ferni's guess, said back when the
 * caller asks for it, is not stored as the caller's. Made-up people; the model and store are fakes.
 */
import { describe, expect, it } from 'vitest';
import { createMemoryWorldFactStore } from '../../temporal/__tests__/memory-store.js';
import { extractWorldAfterCall } from '../register.js';

const user = (content: string) => ({ role: 'user', content });
const ferni = (content: string) => ({ role: 'assistant', content });
const quiz = [
  user('What sport did I play in school again?'),
  ferni("It was rugby, wasn't it?"),
  user('Ha. Anyway, I moved to Asheville.'),
];
const self = (attribute: string, value: string) => ({
  subject: 'self',
  subjectKind: 'self',
  attribute,
  value,
  confidence: 0.9,
});
const reply = [self('school', 'played rugby'), self('location', 'Asheville')];

async function stored(
  flag: 'on' | 'off',
  turns = quiz,
  observations: object[] = reply,
  store = createMemoryWorldFactStore()
) {
  let n = 0;
  await extractWorldAfterCall(
    { userId: 'u1', sessionId: 's1', startedAt: new Date('2026-10-10T15:00:00Z'), turns },
    {
      env: {
        AFTER_CALL_EXTRACTION: 'on',
        WORLD_MODEL_TEMPORAL: 'on',
        COACH_COMMITMENT_CAPTURE: 'off',
        FACT_SWEEP_CALLER_SAID: flag,
      },
      store,
      forgotten: async () => [],
      judge: async () => [],
      llm: async () => JSON.stringify({ observations }),
      newId: () => `f${store.all('u1').length}-${n++}`,
    }
  );
  return store.all('u1').map((f) => f.value);
}

describe('world facts with FACT_SWEEP_CALLER_SAID', () => {
  it("on: Ferni's guess goes, what the caller said stays; off: both are stored", async () => {
    expect(await stored('on')).toEqual(['Asheville']);
    expect(await stored('off')).toEqual(['played rugby', 'Asheville']);
  });

  it('on: a guess they agree to is theirs', async () => {
    expect(await stored('on', [quiz[0], quiz[1], user('Yes, that was it.')], [reply[0]])).toEqual([
      'played rugby',
    ]);
  });

  it("on: a person only Ferni named is dropped, unless they're on file already", async () => {
    const turns = [ferni('I was thinking about Imogen.'), user('Knee surgery is on Tuesday!')];
    const person = { ...self('event', 'knee surgery'), subject: 'Imogen', subjectKind: 'person' };
    expect(await stored('on', turns, [person])).toEqual([]);
    const store = createMemoryWorldFactStore();
    await stored('on', [user('Imogen lives in Bergen.')], [{ ...person, value: 'Bergen' }], store);
    expect(await stored('on', turns, [person], store)).toEqual(['Bergen', 'knee surgery']);
  });

  it('on: a request not to bring something up stays, though only Ferni named it', async () => {
    const turns = [ferni('How is the divorce going?'), user('Can we not talk about that, please?')];
    const avoid = [self('thread', 'avoid: divorce')];
    expect(await stored('on', turns, avoid)).toEqual(['avoid: divorce']);
    const about = [{ ...avoid[0], subject: 'Imogen', subjectKind: 'person' }];
    expect(await stored('on', turns, about)).toEqual(['avoid: divorce']);
    // Any other thread only Ferni named is still a guess
    expect(await stored('on', turns, [self('thread', 'divorce')])).toEqual([]);
  });

  it("on: a label for a situation isn't anyone's words", async () => {
    const turns = [ferni('How is the house hunt?'), user('We saw two flats on Friday.')];
    const flats = { ...self('status', 'saw two flats'), subject: 'house hunt' };
    expect(await stored('on', turns, [{ ...flats, subjectKind: 'situation' }])).toEqual([
      'saw two flats',
    ]);
  });
});
