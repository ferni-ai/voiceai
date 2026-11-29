/**
 * OPENER_SAYS_THE_REASON (#4470): the opener says why Sam asked Ferni to call.
 * Main says "Sam asked me to check in on you" whatever the reason, so Linda
 * hears a check-in when Sam only wanted to thank her for breakfast. The AI
 * disclosure half is fixed text and never changes. Fictional people only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ferniIntro, outboundOpener, partiesOf } from '../opening-line.js';
import { reasonAfterName } from '../opener-reason.js';

const ON = { OPENER_SAYS_THE_REASON: 'on' };
const OFF = {};
const OBJECTIVES = [
  'check_in',
  'deliver_message',
  'general',
  'inquiry',
  'reschedule',
  'cancel',
  'new_appointment',
  'reservation',
  undefined,
];
const CALL_TYPES = ['personal', 'business', 'healthcare', 'restaurant'];
/** Saved by name, saved only as a relation, and no name at all. */
const RECIPIENTS = ['Linda', 'mom', undefined];

const call = (
  objective: string | undefined,
  purpose = 'tell her thanks for breakfast',
  extra: { recipientName?: string; callType?: string } = {}
) => ({
  recipientName: 'Linda',
  userName: 'Sam',
  callType: 'personal',
  objective,
  purpose,
  ...extra,
});

const opener = (c: ReturnType<typeof call>, env: Record<string, string>) =>
  outboundOpener(partiesOf(c, env));

/** The opener up to and including the fixed AI disclosure. */
const disclosureHalf = (text: string, parties: ReturnType<typeof partiesOf>): string => {
  const intro = ferniIntro(parties).toLowerCase();
  expect(text.toLowerCase(), text).toContain(intro);
  return text.slice(0, text.toLowerCase().indexOf(intro) + intro.length);
};

const MAIN_TO_LINDA =
  "Hi Linda, it's Ferni, Sam's AI friend. Sam asked me to check in on you. Is now an okay time?";

describe('flag off', () => {
  it("is main's opener for every objective, call type and recipient", () => {
    for (const objective of OBJECTIVES) {
      for (const callType of CALL_TYPES) {
        for (const recipientName of RECIPIENTS) {
          const c = call(objective, undefined, { callType, recipientName });
          const main = { recipientName, userName: 'Sam', callType };
          expect(opener(c, OFF), `${objective} ${callType} ${recipientName}`).toBe(
            outboundOpener(partiesOf(main, OFF))
          );
          expect(partiesOf(c, OFF)).not.toHaveProperty('reason');
        }
      }
    }
    expect(opener(call('deliver_message'), OFF)).toBe(MAIN_TO_LINDA);
    expect(opener(call('general', 'say happy birthday'), OFF)).toBe(MAIN_TO_LINDA);
  });
});

describe('flag on', () => {
  it("a check-in keeps main's words", () => {
    expect(opener(call('check_in', 'check on her'), ON)).toBe(MAIN_TO_LINDA);
  });

  it('a short thank-you leads with it, in one sentence', () => {
    expect(opener(call('deliver_message', 'tell her thanks for breakfast'), ON)).toBe(
      "Hi Linda, it's Ferni, Sam's AI friend. Sam wanted me to say thanks for breakfast. Is now an okay time?"
    );
    expect(opener(call('general', 'Thank Linda for the lasagna!'), ON)).toBe(
      "Hi Linda, it's Ferni, Sam's AI friend. Sam wanted me to say thanks for the lasagna. Is now an okay time?"
    );
    expect(opener(call('general', 'say thank you'), ON)).toBe(
      "Hi Linda, it's Ferni, Sam's AI friend. Sam wanted me to say thanks. Is now an okay time?"
    );
  });

  it('a birthday wish leads with it', () => {
    for (const purpose of ['say happy birthday', 'wish her a happy birthday']) {
      expect(opener(call('general', purpose), ON), purpose).toBe(
        "Hi Linda, it's Ferni, Sam's AI friend. Sam wanted me to wish you a happy birthday. Is now an okay time?"
      );
    }
  });

  it('any other message or general call says Sam asked Ferni to give them a call', () => {
    const giveACall =
      "Hi Linda, it's Ferni, Sam's AI friend. Sam asked me to give you a call. Is now an okay time?";
    expect(opener(call('deliver_message', "tell her I'll be late"), ON)).toBe(giveACall);
    expect(opener(call('general', 'see if she is free saturday'), ON)).toBe(giveACall);
  });

  it("never says the user's words in a way that points at the wrong person or splices clauses", () => {
    for (const purpose of [
      'tell her thanks for her help', // "her help" said to her
      "tell her thanks for breakfast and I'll call tonight",
      'tell her thanks for breakfast, love you',
      'tell her thanks for the most amazing breakfast at the diner yesterday', // over 6 words
      'tell her thanksgiving is at noon', // "thanks" is a whole word, never a prefix
      'thank her for breakfast?',
    ]) {
      expect(opener(call('deliver_message', purpose), ON), purpose).toContain(
        'Sam asked me to give you a call.'
      );
    }
  });

  it('a contact saved only as a relation hears no detail until Ferni knows who answered', () => {
    const c = call('deliver_message', 'tell her thanks for breakfast', { recipientName: 'mom' });
    expect(opener(c, ON)).toBe(
      "Hi, is this Sam's mom? It's Ferni, Sam's AI friend. Sam asked me to give you a call. Is now an okay time?"
    );
  });

  it("business, healthcare and restaurant calls, and every other objective, keep main's text", () => {
    for (const callType of ['business', 'healthcare', 'restaurant']) {
      const c = call('deliver_message', undefined, { callType });
      expect(opener(c, ON), callType).toBe(opener(c, OFF));
    }
    for (const objective of ['inquiry', 'reschedule', 'cancel', 'new_appointment', 'reservation']) {
      expect(opener(call(objective), ON), objective).toBe(MAIN_TO_LINDA);
    }
    // An older dispatch carries the purpose as its objective: not a known reason, so main's words.
    expect(opener(call('tell her thanks for breakfast'), ON)).toBe(MAIN_TO_LINDA);
  });

  it('the AI disclosure half is identical to main in every case', () => {
    for (const objective of OBJECTIVES) {
      for (const callType of CALL_TYPES) {
        for (const recipientName of RECIPIENTS) {
          const c = call(objective, undefined, { callType, recipientName });
          const label = `${objective} ${callType} ${recipientName}`;
          const on = opener(c, ON);
          expect(disclosureHalf(on, partiesOf(c, ON)), label).toBe(
            disclosureHalf(opener(c, OFF), partiesOf(c, OFF))
          );
          expect(on, label).toMatch(/\bAI\b/);
          expect(on, label).not.toMatch(/—|…|\.\.\./);
        }
      }
    }
  });

  it('a family check-in still opens with its own dispatched line', () => {
    const openingLine = "Good morning Linda, it's Ferni. Sam asked me to check in on you.";
    const parties = partiesOf({ ...call('general'), kind: 'family_checkin', openingLine }, ON);
    expect(outboundOpener(parties)).toBe(openingLine);
  });
});

describe('reasonAfterName', () => {
  it("is main's words with no reason, and the user's words only to someone greeted by name", () => {
    expect(reasonAfterName(undefined, true)).toBe('asked me to check in on you');
    const thanks = { objective: 'deliver_message', purpose: 'tell her thanks for breakfast' };
    expect(reasonAfterName(thanks, true)).toBe('wanted me to say thanks for breakfast');
    expect(reasonAfterName(thanks, false)).toBe('asked me to give you a call');
  });
});

// The reply to "Hello?" under CALL_OPENING_AMD is the opener itself, so it carries the same sentence.
describe('the AMD first-reply rule', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('quotes the same opener, reason included', async () => {
    vi.stubEnv('CALL_OPENING_AMD', 'on');
    vi.stubEnv('OPENER_SAYS_THE_REASON', 'on');
    const { outboundCallContextBuilder, setOutboundCallContext, clearOutboundCallContext } =
      await import('../../../intelligence/context-builders/external/outbound-call-context.js');
    const live = {
      recipientName: 'Linda',
      userName: 'Sam',
      callId: 'call-4470',
      recipientPhone: '+15555550142',
      callType: 'personal' as const,
      objective: 'deliver_message',
      purpose: 'tell her thanks for breakfast',
      script: '',
      complianceScript: '',
      mustConfirm: [],
      mustNotDo: [],
      informationToGather: [],
      originalSessionId: '',
      kind: 'on_behalf' as const,
    };
    setOutboundCallContext('session-4470', live);
    try {
      const injections = await outboundCallContextBuilder.build({
        services: { sessionId: 'session-4470' },
      } as never);
      const prompt = injections.map((i) => i.content).join('\n');
      expect(prompt).toContain(
        `"Hi Linda, it's Ferni, Sam's AI friend. Sam wanted me to say thanks for breakfast. Is now an okay time?"`
      );
      expect(prompt).not.toContain('Sam asked me to check in on you');
    } finally {
      clearOutboundCallContext('session-4470');
    }
  });
});
