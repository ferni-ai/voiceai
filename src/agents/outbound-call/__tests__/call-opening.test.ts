import { describe, expect, it, vi } from 'vitest';
import {
  openOnBehalfCall,
  voicemailInstructions,
  type CallOpeningPorts,
  type FirstWords,
} from '../call-opening.js';
import {
  outboundOpener,
  partiesOf,
  reasonOnceConfirmed,
  type OutboundParties,
} from '../../../services/outreach/opening-line.js';

const dad: OutboundParties = { recipientName: 'Doug', sponsorName: 'Seth', personal: true };

function phone(answered: boolean | Error, heard: FirstWords | Error) {
  const order: string[] = [];
  const ports = {
    waitForAnswer: vi.fn(async () => {
      if (answered instanceof Error) throw answered;
      return answered;
    }),
    hearFirstWords: vi.fn(async () => {
      if (heard instanceof Error) throw heard;
      return heard;
    }),
    say: vi.fn(async (text: string) => void order.push(`say: ${text}`)),
    answerScreener: vi.fn(async (text: string) => void order.push(`screener: ${text}`)),
    leaveVoicemail: vi.fn(async () => void order.push('voicemail')),
    hangUp: vi.fn(async (d?: string) => void order.push(`hang up${d ? ` (${d})` : ''}`)),
  } satisfies CallOpeningPorts;
  return { ports, order };
}

describe('opening a call', () => {
  it('says nothing until someone answers, and hangs up if nobody does', async () => {
    const { ports, order } = phone(false, { category: 'human', transcript: 'Hello?' });
    await expect(openOnBehalfCall(dad, ports)).resolves.toBe('not_answered');
    expect(ports.hearFirstWords).not.toHaveBeenCalled();
    expect(order).toEqual(['hang up']);
  });

  it('lets the normal reply to "Hello?" be the opener, so only one voice answers', async () => {
    const { ports, order } = phone(true, { category: 'human', transcript: 'Hello?' });
    await expect(openOnBehalfCall(dad, ports)).resolves.toBe('person');
    expect(order).toEqual([]);
  });

  it('says the one opener to a silent pickup', async () => {
    const { ports, order } = phone(true, { category: 'uncertain', transcript: '' });
    await expect(openOnBehalfCall(dad, ports)).resolves.toBe('silence');
    expect(order).toEqual([
      "say: Hi Doug, it's Ferni, Seth's AI friend. Seth asked me to check in on you. Is now an okay time?",
    ]);
    expect(order).toEqual([`say: ${outboundOpener(dad)}`]);
  });

  it('treats an unclear answer as a person, never as a machine', async () => {
    const { ports } = phone(true, { category: 'uncertain', transcript: 'yeah hi' });
    await expect(openOnBehalfCall(dad, ports)).resolves.toBe('person');
    expect(ports.leaveVoicemail).not.toHaveBeenCalled();
    expect(ports.hangUp).not.toHaveBeenCalled();
  });

  it('leaves a voicemail after the greeting, then hangs up as voicemail_left', async () => {
    const { ports, order } = phone(true, { category: 'machine-vm', transcript: 'leave a message' });
    await expect(openOnBehalfCall(dad, ports)).resolves.toBe('voicemail');
    expect(order).toEqual(['voicemail', 'hang up (voicemail_left)']);
  });

  it('hangs up quietly on a full mailbox or a phone menu, as unreachable', async () => {
    for (const category of ['machine-unavailable', 'machine-ivr'] as const) {
      const { ports, order } = phone(true, { category, transcript: 'mailbox is full' });
      await expect(openOnBehalfCall(dad, ports)).resolves.toBe('unreachable');
      expect(order).toEqual(['hang up (unreachable)']);
      expect(ports.say).not.toHaveBeenCalled();
    }
  });

  it('never speaks or throws when something breaks; hangs up only if nobody had answered', async () => {
    const beforeAnswer = phone(new Error('room gone'), { category: 'human', transcript: '' });
    await expect(openOnBehalfCall(dad, beforeAnswer.ports)).resolves.toBe('error');
    expect(beforeAnswer.order).toEqual(['hang up']);

    const afterAnswer = phone(true, new Error('detector down'));
    await expect(openOnBehalfCall(dad, afterAnswer.ports)).resolves.toBe('error');
    expect(afterAnswer.order).toEqual([]); // the conversation carries on
  });

  it('still resolves when the hang-up after a failure fails too', async () => {
    const { ports } = phone(new Error('room gone'), { category: 'human', transcript: '' });
    ports.hangUp.mockRejectedValueOnce(new Error('room service down'));
    await expect(openOnBehalfCall(dad, ports)).resolves.toBe('error');
  });
});

describe('the voicemail', () => {
  it('opens with the same AI disclosure, says why, points back to Seth, and ends itself', () => {
    const text = voicemailInstructions(dad, 'see if he is still on for Sunday dinner');
    expect(text).toContain(`"Hi Doug, it's Ferni, Seth's AI friend."`);
    expect(text).toContain('see if he is still on for Sunday dinner');
    expect(text).toContain('call or text Seth');
    expect(text).toContain('nothing urgent');
    expect(text).toContain("Don't call endCall");
    expect(voicemailInstructions({ ...dad, personal: false }, 'x')).not.toContain('nothing urgent');
  });

  it('names nobody it does not know', () => {
    const text = voicemailInstructions({ personal: true }, 'say hello');
    expect(text).toContain(`"Hi, it's Ferni, an AI friend."`);
    expect(text).not.toMatch(/undefined/);
  });

  // The live on-behalf voicemail, written out in full: any change to these words is deliberate.
  it('is these exact words, personal and named', () => {
    expect(
      voicemailInstructions(
        { recipientName: 'Alex', sponsorName: 'Sam', personal: true },
        'see if Alex is free on Sunday'
      )
    ).toBe(
      [
        'This is a voicemail, not a conversation, and the greeting has finished.',
        'Ignore the opener instruction. Leave ONE short, warm message, under 20 seconds, then stop.',
        `Start with exactly: "Hi Alex, it's Ferni, Sam's AI friend." Then, in your own natural words:`,
        "- That it's nothing urgent.",
        '- In one sentence, why Sam wanted to reach them: see if Alex is free on Sunday.',
        '- No need to call you back; they can just call or text Sam.',
        '- "Thanks, bye!"',
        "No questions (it's a recording), no numbers they don't already have, nothing private.",
        "Don't call endCall; the call ends by itself after your message.",
      ].join('\n')
    );
  });

  it('is these exact words, for a business with no names', () => {
    expect(voicemailInstructions({ personal: false }, 'confirm the table for two')).toBe(
      [
        'This is a voicemail, not a conversation, and the greeting has finished.',
        'Ignore the opener instruction. Leave ONE short, warm message, under 20 seconds, then stop.',
        `Start with exactly: "Hi, this is Ferni, an AI calling on someone's behalf." Then, in your own natural words:`,
        '- In one sentence, why the person who asked you to call wanted to reach them: confirm the table for two.',
        '- No need to call you back; they can just call or text the person who asked you to call.',
        '- "Thanks, bye!"',
        "No questions (it's a recording), no numbers they don't already have, nothing private.",
        "Don't call endCall; the call ends by itself after your message.",
      ].join('\n')
    );
  });
});

// CALL_VOICEMAIL_THEIR_WORDS: the caller passes `intent` only with the flag on
// (livekit-call-opening.ts); without it the message is main's, pinned above.
describe('the voicemail, in their words', () => {
  const linda: OutboundParties = { recipientName: 'Linda', sponsorName: 'Sam', personal: true };
  const NOT_URGENT = "- That it's nothing urgent.";
  const said = (purpose: string, objective: string, parties = linda) =>
    voicemailInstructions(parties, purpose, { objective });

  it('never calls a time-sensitive message "nothing urgent" (main did)', () => {
    const flight = 'tell her the flight lands at 5';
    expect(voicemailInstructions(linda, flight)).toContain(NOT_URGENT); // main
    expect(said(flight, 'deliver_message')).not.toContain('nothing urgent');
    // the clock wins even on a call with no stated aim
    for (const timed of [
      'remind Linda the flight lands at 5',
      'dinner moved to 6:30',
      'see if she can still come tonight',
      'she should call the hospital',
      'the table is booked for 7pm',
    ]) {
      expect(said(timed, 'general'), timed).not.toContain('nothing urgent');
    }
  });

  it('a check-in, or a call with no stated aim, still says it is nothing urgent', () => {
    expect(said('check on Linda', 'check_in')).toContain(NOT_URGENT);
    expect(said('say thank you for breakfast', 'general')).toContain(NOT_URGENT);
  });

  it('only a check-in or general call can be "nothing urgent"', () => {
    expect(said('say thank you for breakfast', 'deliver_message')).not.toContain('nothing urgent');
    expect(said('say thank you for breakfast', 'say thanks')).not.toContain('nothing urgent');
  });

  it('matches clock words whole, and "not urgent" is not urgent', () => {
    expect(said('thank her for the landscaping tips', 'general')).toContain(NOT_URGENT);
    expect(said('tell her it is not urgent', 'general')).toContain(NOT_URGENT);
    expect(said('ask what 3 things she wants for her birthday', 'general')).toContain(NOT_URGENT);
  });

  it("passes on the user's words warmly, never as a reason for calling", () => {
    const love = 'tell her I love her';
    expect(voicemailInstructions(linda, love)).toContain(
      'why Sam wanted to reach them: tell her I love her'
    ); // main
    const text = said(love, 'deliver_message');
    expect(text).toContain('What Sam wants Linda to hear, passed on warmly the way Sam meant it');
    expect(text).toContain(`Sam's own words: "tell her I love her"`);
    expect(text).toContain('"I" means Sam, and "her", "him" or "them" means Linda');
    expect(text).not.toContain('reason for calling: ');
    expect(text).not.toContain('wanted to reach them');
  });

  it('is these exact words, personal and named', () => {
    expect(said('say thank you for breakfast', 'general')).toBe(
      [
        'This is a voicemail, not a conversation, and the greeting has finished.',
        'Ignore the opener instruction. Leave ONE short, warm message, under 20 seconds, then stop.',
        `Start with exactly: "Hi Linda, it's Ferni, Sam's AI friend." Then, in your own natural words:`,
        `- What Sam wants Linda to hear, passed on warmly the way Sam meant it, in a sentence or two. Sam's own words: "say thank you for breakfast". In them "I" means Sam, and "her", "him" or "them" means Linda. Say it to Linda, about Sam; don't read out the request or call it a reason for calling.`,
        "- That it's nothing urgent.",
        '- No need to call you back; they can just call or text Sam.',
        '- "Thanks, bye!"',
        "No questions (it's a recording), no numbers they don't already have, nothing private.",
        "Don't call endCall; the call ends by itself after your message.",
      ].join('\n')
    );
  });

  it('a contact saved only as a relation is named that way, never "them"', () => {
    const mom: OutboundParties = { relation: 'mom', sponsorName: 'Sam', personal: true };
    expect(said('tell her I miss her', 'deliver_message', mom)).toContain(
      "What Sam wants Sam's mom to hear"
    );
  });

  it("a business call, and a family check-in, keep main's message", () => {
    const business: OutboundParties = { personal: false };
    expect(said('confirm the table for two', 'reservation', business)).toBe(
      voicemailInstructions(business, 'confirm the table for two')
    );
    const checkin: OutboundParties = { ...linda, checkin: true };
    const purpose = 'Sam asked you to check in on Linda.';
    expect(said(purpose, 'See how Linda is doing.', checkin)).toBe(
      voicemailInstructions(checkin, purpose)
    );
    expect(voicemailInstructions(checkin, purpose)).toContain(NOT_URGENT);
  });
});

// OPENER_SAYS_THE_REASON: a mailbox can be shared, so with the flag on a personal voicemail
// says who called for whom and asks for a call back; it never says why or what the user said.
// partiesOf carries the reason only with the flag on. Fictional people and purposes only.
describe('the voicemail, with OPENER_SAYS_THE_REASON', () => {
  const ON = { OPENER_SAYS_THE_REASON: 'on' };
  const OFF = {};
  const PURPOSES = [
    'tell her thanks for the casserole',
    'tell her the biopsy came back clear',
    "remind her about Sunday's dinner at the lake house",
    'say happy birthday',
  ];
  // Not "thanks": the message ends "Thanks, bye!" in every case.
  const PURPOSE_WORDS = /casserole|biopsy|sunday|lake house|birthday|remind|neighbor/i;
  const call = (purpose: string, extra: Record<string, unknown> = {}) => ({
    recipientName: 'Linda',
    userName: 'Sam',
    callType: 'personal',
    objective: 'deliver_message',
    purpose,
    ...extra,
  });
  const SHAPES: Array<Record<string, unknown>> = [
    {},
    { recipientName: 'mom' },
    { recipientName: undefined },
    { objective: 'general' },
    { objective: 'check_in' },
    { kind: 'family_checkin', openingLine: "Good morning Linda, it's Ferni." },
    { fullContext: true, background: 'she brought a casserole', relationship: 'neighbor' },
  ];

  it('never carries the purpose, with or without the their-words message', () => {
    for (const purpose of PURPOSES) {
      for (const shape of SHAPES) {
        const parties = partiesOf(call(purpose, shape), ON);
        for (const intent of [undefined, { objective: 'deliver_message' }]) {
          const text = voicemailInstructions(parties, purpose, intent);
          const label = `${purpose} ${JSON.stringify(shape)} ${JSON.stringify(intent)}`;
          expect(text, label).not.toContain(purpose);
          expect(text, label).not.toMatch(PURPOSE_WORDS);
          expect(text, label).toMatch(/call or text Sam back/);
          // A family check-in's intro names no AI on purpose (main's check-in honesty rule)
          if (!parties.checkin) expect(text, label).toMatch(/\bAI\b/);
        }
      }
    }
  });

  it('is these exact words, personal and named', () => {
    expect(voicemailInstructions(partiesOf(call(PURPOSES[0] ?? ''), ON), PURPOSES[0] ?? '')).toBe(
      [
        'This is a voicemail, not a conversation, and the greeting has finished.',
        'Ignore the opener instruction. Leave ONE short, warm message, under 20 seconds, then stop.',
        `Start with exactly: "Hi Linda, it's Ferni, Sam's AI friend." Then, in your own natural words:`,
        '- That Sam asked you to call, and they can call or text Sam back when they get a chance.',
        '- Nothing about why Sam called or anything Sam said: someone else may hear this mailbox.',
        '- "Thanks, bye!"',
        "No questions (it's a recording), no numbers they don't already have, nothing private.",
        "Don't call endCall; the call ends by itself after your message.",
      ].join('\n')
    );
  });

  it("flag off is main's voicemail, purpose included", () => {
    for (const purpose of PURPOSES) {
      for (const shape of SHAPES) {
        const parties = partiesOf(call(purpose, shape), OFF);
        expect(parties.reason).toBeUndefined();
        const text = voicemailInstructions(parties, purpose);
        expect(text, `${purpose} ${JSON.stringify(shape)}`).toContain(purpose);
      }
    }
  });

  it("a business call's voicemail keeps main's words with the flag on", () => {
    const c = call('confirm the table for two', { callType: 'restaurant' });
    expect(voicemailInstructions(partiesOf(c, ON), 'confirm the table for two')).toBe(
      voicemailInstructions(partiesOf(c, OFF), 'confirm the table for two')
    );
  });

  // partiesOf gives only a personal call a reason, so each reader's own `personal` check (the
  // voicemail, the opener, confirmsFirst) is what keeps another caller on main's business words.
  it("a business call keeps main's words even when its parties carry a reason", () => {
    const purpose = 'confirm the table for two';
    for (const callType of ['business', 'healthcare', 'restaurant']) {
      for (const recipientName of ['Linda', 'mom', undefined]) {
        const main = partiesOf(call(purpose, { callType, recipientName }), OFF);
        const withReason = { ...main, reason: { objective: 'deliver_message', purpose } };
        const label = `${callType} ${recipientName}`;
        expect(withReason.personal, label).toBe(false);
        expect(outboundOpener(withReason), label).toBe(outboundOpener(main));
        expect(reasonOnceConfirmed(withReason), label).toBeUndefined();
        for (const intent of [undefined, { objective: 'deliver_message' }]) {
          const text = voicemailInstructions(withReason, purpose, intent);
          expect(text, label).toBe(voicemailInstructions(main, purpose, intent));
          expect(text, label).toContain(`why Sam wanted to reach them: ${purpose}`);
          expect(text, label).not.toContain('Nothing about why Sam called');
        }
      }
    }
  });
});
