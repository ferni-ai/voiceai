/**
 * Ferni never states a memory he can't point to (memory-claim-guard.ts, memory-claims.ts).
 * Nightly sweep Dec 2026 (#4580): invented history on 2 to 4 calls a night, mostly the
 * memory quiz ("How did my move to Seattle go?" with no Seattle on record). Fictional
 * callers and facts only.
 */
import { ReadableStream } from 'node:stream/web';
import { describe, expect, it } from 'vitest';

import { TURN_CONTEXT_HEADER } from '../../multi-agent/turn-context-header.js';
import { withMemoryClaimGuard } from '../memory-claim-guard.js';
import {
  asksToRecall,
  claimGrounded,
  groundingOf,
  honestMemoryLine,
  memoryClaimOf,
} from '../memory-claims.js';

const ON = { MEMORY_SPEECH_GROUNDED: 'on' };

type Ctx = { items: unknown[] };
const msg = (role: string, text: string): unknown => ({ type: 'message', role, content: [text] });

/** A call: instructions with a recall note, an earlier exchange, and the caller's latest words. */
function callWith(
  latest: string,
  recall = 'Recalled: mom lives in Tucson. Moving to Austin in March for Brightline.'
): Ctx {
  return {
    items: [
      msg('system', `You are Ferni.\n${recall}`),
      msg('user', 'Hey, it is me again.'),
      msg('assistant', 'Hey Dana! Your sister Priya sounds great.'),
      msg('user', latest),
    ],
  };
}

function replyOf(chunks: string[]): ReadableStream<string> {
  return new ReadableStream<string>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

async function spoken(
  chunks: string[],
  ctx: Ctx,
  env: Record<string, string> = ON
): Promise<string> {
  const out = await withMemoryClaimGuard(replyOf(chunks), ctx, env);
  const reader = (out as unknown as ReadableStream<string>).getReader();
  let text = '';
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    text += typeof next.value === 'string' ? next.value : '';
  }
  return text;
}

describe('memory claims', () => {
  it('reads names, places, numbers, months and days as specifics', () => {
    expect(
      memoryClaimOf('You said your interview with Brightline is on Thursday at 3.', false)
        ?.specifics
    ).toEqual(['brightline', 'thursday', '3']);
    expect(memoryClaimOf('You told me that, I remember.', false)?.specifics).toEqual([]);
  });

  it('knows a question about the caller own life', () => {
    expect(asksToRecall('Where does my mom live?')).toBe(true);
    expect(asksToRecall('When am I moving to Austin?')).toBe(true);
    expect(asksToRecall('What is the capital of France?')).toBe(false);
  });

  it('a question is never a claim', () => {
    expect(memoryClaimOf('Did you tell me about Lisbon?', true)).toBeUndefined();
  });

  it('a cited claim stands on the record, not on Ferni own earlier words', () => {
    const grounding = groundingOf(callWith('How are things?'));
    const tucson = memoryClaimOf('You told me your mom lives in Tucson.', false);
    const priya = memoryClaimOf('You mentioned your sister Priya.', false);
    expect(tucson && claimGrounded(tucson, grounding)).toBe(true);
    // Priya is only in Ferni's own earlier reply: a memory he invented stays invented.
    expect(priya && claimGrounded(priya, grounding)).toBe(false);
  });

  it('matches a small number to its word', () => {
    const grounding = groundingOf(callWith('Hi', 'Recalled: has three kids.'));
    const claim = memoryClaimOf('You told me you have 3 kids.', false);
    expect(claim && claimGrounded(claim, grounding)).toBe(true);
  });
});

describe('withMemoryClaimGuard', () => {
  it('turns an invented cited memory into a question and ends the reply', async () => {
    const text = await spoken(
      ['Oh nice. ', 'You told me your trip to Lisbon was in June. ', 'How was it?'],
      callWith('I just got back from a trip.')
    );
    expect(text).toContain('Oh nice.');
    expect(text).not.toMatch(/You told me your trip/);
    expect(text).toContain('did you tell me your trip to Lisbon was in June?');
    expect(text).not.toContain('How was it?');
  });

  it('keeps a cited memory the record holds', async () => {
    const reply = ['You told me your mom lives in Tucson. ', 'Is she doing okay?'];
    expect(await spoken(reply, callWith('My mom called today.'))).toBe(reply.join(''));
  });

  it('a question about my life cannot ground its own answer', async () => {
    const text = await spoken(
      ['Your move to Seattle went really well, ', 'you loved the new place.'],
      callWith('How did my move to Seattle go?')
    );
    expect(text).not.toContain('went really well');
    expect(text).toContain("I don't think you've told me that one yet.");
  });

  it('answers from the record pass untouched', async () => {
    const reply = ['Your mom lives in Tucson.'];
    expect(await spoken(reply, callWith('Where does my mom live?'))).toBe(reply.join(''));
  });

  it('a statement with no specifics is never cut on a self question', async () => {
    const reply = ['You have a lot on your plate right now.'];
    expect(await spoken(reply, callWith('What should I do about my week?'))).toBe(reply.join(''));
  });

  it('shadow changes nothing', async () => {
    const reply = ['You told me your trip to Lisbon was in June. ', 'How was it?'];
    const text = await spoken(reply, callWith('Hi'), { MEMORY_SPEECH_GROUNDED: 'shadow' });
    expect(text).toBe(reply.join(''));
  });

  it('off changes nothing', async () => {
    const reply = ['You told me your trip to Lisbon was in June. ', 'How was it?'];
    expect(await spoken(reply, callWith('Hi'), {})).toBe(reply.join(''));
  });

  it('a claim found in a tool result stands', async () => {
    const ctx = callWith('What did I say about my dentist?', 'Recalled: nothing.');
    ctx.items.push({
      type: 'function_call_output',
      output: 'dentist appointment with Dr Okafor on Friday',
    });
    const reply = ['You said your appointment with Okafor is on Friday.'];
    expect(await spoken(reply, ctx)).toBe(reply.join(''));
  });

  it('reads the caller ask past a turn-context note, and grounds on the note', async () => {
    const note = (text: string): unknown => msg('user', `${TURN_CONTEXT_HEADER}\n${text}`);
    const seattle: Ctx = {
      items: [
        msg('system', 'You are Ferni.'),
        msg('user', 'How did my move to Seattle go?'),
        note('Recalled: moving to Austin.'),
      ],
    };
    const cut = await spoken(['Your move to Seattle went great.'], seattle);
    expect(cut).toContain("I don't think you've told me that one yet.");
    const austin: Ctx = {
      items: [
        msg('system', 'You are Ferni.'),
        msg('user', 'When am I moving?'),
        note('Recalled: moving to Austin in March.'),
      ],
    };
    const reply = ['You are moving to Austin in March.'];
    expect(await spoken(reply, austin)).toBe(reply.join(''));
  });

  it('never cuts general knowledge or advice', async () => {
    const cases: Array<[string, string]> = [
      ['Can you tell me about the Eiffel Tower?', "It's in Paris, finished in 1889."],
      ['I was wondering, what is the capital of France?', "That's Paris."],
      ['What should I do this weekend?', 'You could take a walk in Central Park.'],
      ['Do I need a coat for my trip?', 'It gets cold there in December.'],
    ];
    for (const [ask, reply] of cases) {
      expect(await spoken([reply], callWith(ask))).toBe(reply);
    }
  });

  it('never cuts a teammate name', async () => {
    const reply = ['Sure, Maya can help you with that.'];
    expect(await spoken(reply, callWith('Can I talk to someone else about my budget?'))).toBe(
      reply.join('')
    );
  });

  it('lets a tool call after a cut run, and drops the words after it', async () => {
    const tool = { id: 'c1', delta: { role: 'assistant', toolCalls: [{ name: 'recallMemory' }] } };
    const chunks: Array<string | object> = [
      'You told me your trip to Lisbon was in June. ',
      tool,
      'It was lovely.',
    ];
    const stream = new ReadableStream<string | object>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    });
    const out = await withMemoryClaimGuard(stream, callWith('Hi'), ON);
    const got: Array<string | object> = [];
    const reader = (out as unknown as ReadableStream<string | object>).getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read())
      got.push(next.value);
    expect(got).toContain(tool);
    expect(got.join('')).not.toContain('lovely');
  });
});

describe('withMemoryClaimGuard, replies a friend gives (second review)', () => {
  const keeps: Array<[string, string]> = [
    [
      'My sister Priya is visiting next Tuesday, what should I cook for her?',
      'Your sister Priya would love a big lasagna.',
    ],
    [
      'My interview with Corvex is on the 14th at 3pm, how should I prep?',
      'For your Corvex interview, start with their mission page.',
    ],
    ['Is my rent too high at 2400 a month?', 'At 2400 a month, your rent is on the high side.'],
    [
      'My mom is sick. Am I a bad son for not visiting her in Tucson?',
      'You are not a bad son. Your mom knows you care.',
    ],
    [
      'What should I get my mom for Christmas?',
      'Your mom might love a cozy blanket for Christmas.',
    ],
    ['How do I convince my boss to give me a raise?', 'Bring your Q3 results to a Friday meeting.'],
    [
      'Should I talk to Maya about my budget?',
      'Yes, your budget is exactly what Maya is great at.',
    ],
  ];
  it.each(keeps)('keeps the reply to "%s"', async (ask, reply) => {
    expect(await spoken([reply], callWith(ask, 'Recalled: nothing yet.'))).toBe(reply);
  });

  it('still cuts an invented answer to a recall question', async () => {
    const text = await spoken(
      ['Your dog Biscuit loved the beach.'],
      callWith('How did my weekend go?')
    );
    expect(text).toContain("I don't think you've told me that one yet.");
  });

  it('judges a sentence a tool call splits as one sentence, words first', async () => {
    const tool = { id: 'c2', delta: { role: 'assistant', toolCalls: [{ name: 'recallMemory' }] } };
    const chunks: Array<string | object> = [
      'You told me your trip to Lisbon',
      tool,
      ' was in June.',
    ];
    const stream = new ReadableStream<string | object>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    });
    const out = await withMemoryClaimGuard(stream, callWith('Hi'), ON);
    const got: Array<string | object> = [];
    const reader = (out as unknown as ReadableStream<string | object>).getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read())
      got.push(next.value);
    expect(got[0]).toBe(
      'Wait, did you tell me your trip to Lisbon was in June? I might be mixing that up.'
    );
    expect(got[1]).toBe(tool);
  });
});

describe('withMemoryClaimGuard, third review', () => {
  it('a possessive or an ordinal in the record still grounds the claim', async () => {
    const wedding: Ctx = {
      items: [
        msg('system', 'You are Ferni.'),
        msg('user', "My sister Priya's wedding is in June."),
        msg('assistant', 'Oh how lovely!'),
        msg('user', "Do you remember when my sister's wedding is?"),
      ],
    };
    const reply = ['Your sister Priya is getting married in June.'];
    expect(await spoken(reply, wedding)).toBe(reply.join(''));
    const birthday = callWith('When is my birthday?', 'Recalled: birthday December 14th.');
    expect(await spoken(['Your birthday is December 14.'], birthday)).toBe(
      'Your birthday is December 14.'
    );
    const brunch = callWith('Hi', "Recalled: planning the Mother's Day brunch.");
    expect(await spoken(["You mentioned the Mother's Day brunch."], brunch)).toBe(
      "You mentioned the Mother's Day brunch."
    );
  });

  const advice: Array<[string, string]> = [
    ["What's my best move here with the car?", 'Your best bet is to call the dealer on Monday.'],
    ['What do my blood test numbers mean?', 'Your numbers are worth a talk with Dr. Patel.'],
    ['Which is my best option, Fidelity or Vanguard?', 'Your best pick is Vanguard for low fees.'],
    ['Where is my nearest pharmacy?', 'Your nearest is probably the CVS on Main Street.'],
  ];
  it.each(advice)('an advice question with "my" is not recall: "%s"', async (ask, reply) => {
    expect(await spoken([reply], callWith(ask, 'Recalled: nothing yet.'))).toBe(reply);
  });

  it('asks "did you mention" for a mentioned thing', () => {
    const claim = memoryClaimOf('You mentioned the Lisbon trip.', false);
    expect(claim && honestMemoryLine(claim)).toBe(
      'Wait, did you mention the Lisbon trip? I might be mixing that up.'
    );
  });
});

describe('withMemoryClaimGuard, final review', () => {
  it('listening back without specifics is never cut', async () => {
    for (const reply of [
      "You said you've been feeling overwhelmed at work.",
      'You said earlier you were exhausted.',
      "You said it yourself, you're stronger than you think.",
    ]) {
      expect(await spoken([reply], callWith('Work has been crazy, I can not keep up.'))).toBe(
        reply
      );
    }
  });

  it('a date from a tool grounds the spoken date', async () => {
    const ctx = callWith('When is my flight?', 'Recalled: nothing yet.');
    ctx.items.push({ type: 'function_call_output', output: '{"departs":"2027-01-05T08:30"}' });
    const reply = ['Your flight is on Tuesday, January 5th at 8:30.'];
    expect(await spoken(reply, ctx)).toBe(reply.join(''));
  });

  it('asks back "I remember you saying" as a whole question', () => {
    const claim = memoryClaimOf('I remember you saying Grandma Rosa made tamales.', false);
    expect(claim && honestMemoryLine(claim)).toBe(
      'Wait, did you tell me Grandma Rosa made tamales? I might be mixing that up.'
    );
  });
});

describe('withMemoryClaimGuard, fifth review', () => {
  it.each([
    "You said it's in June, right after the wedding.",
    "You said it'd be Priya hosting this year.",
    'You said it starts Monday in Denver.',
  ])('a real citation after "you said it" is still checked: "%s"', async (reply) => {
    const text = await spoken([reply], callWith('Hi', 'Recalled: nothing yet.'));
    expect(text).toContain('I might be mixing that up.');
  });

  it('an order number is not a date', async () => {
    const ctx = callWith('Hi', 'Recalled: order PO-2024-11-03 placed.');
    const text = await spoken(['You mentioned the order arrives in November.'], ctx);
    expect(text).toContain('I might be mixing that up.');
  });
});

describe('honest memory lines', () => {
  const line = (sentence: string): string | undefined => {
    const claim = memoryClaimOf(sentence, false);
    return claim && honestMemoryLine(claim);
  };

  it('reads as a whole question', () => {
    expect(line('I remember you hated your job at Corvex.')).toBe(
      'Wait, did you tell me you hated your job at Corvex? I might be mixing that up.'
    );
    expect(line('You said, your landlord in Fresno is selling.')).toBe(
      'Wait, did you tell me your landlord in Fresno is selling? I might be mixing that up.'
    );
  });

  it('agreement and a claim with too little to check are not cut', () => {
    expect(memoryClaimOf('Like you said, Mondays are the worst.', false)).toBeUndefined();
    const hard = memoryClaimOf("I remember you said that's been hard.", false);
    expect(hard && claimGrounded(hard, groundingOf(callWith('Hi')))).toBe(true);
  });
});

describe('withMemoryClaimGuard, model chunks', () => {
  it('sends the honest line in the shape of the model chunks', async () => {
    const chunk = (content: string): object => ({
      id: 'r1',
      delta: { role: 'assistant', content },
    });
    const stream = new ReadableStream<object>({
      start(controller) {
        controller.enqueue(chunk('You told me your trip to Lisbon was in June. '));
        controller.close();
      },
    });
    const out = await withMemoryClaimGuard(stream, callWith('Hi'), ON);
    const reader = (out as unknown as ReadableStream<object>).getReader();
    const first = (await reader.read()).value as { id: string; delta: { content: string } };
    expect(first.id).toBe('r1');
    expect(first.delta.content).toContain('did you tell me your trip to Lisbon was in June?');
  });
});
