/**
 * OPENER_SAYS_THE_REASON (#4470): Ferni says why Sam asked it to call.
 * Main says "Sam asked me to check in on you" whatever the reason, so Linda
 * hears a check-in when Sam only wanted to thank her for breakfast. The AI
 * disclosure is fixed text and never changes.
 *
 * Confirm first (Seth, 2026-12-04): whoever answers Linda's number may not be
 * Linda, so the opener only asks "Hi, is this Linda?", and the reason follows
 * her yes (reasonOnceConfirmed). Fictional people only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ferniIntro, outboundOpener, partiesOf, reasonOnceConfirmed } from '../opening-line.js';
import { reasonAfterName } from '../opener-reason.js';

// partiesOf gives only a personal call a reason, so the call prompt (which calls partiesOf itself)
// can't otherwise meet a business call with one. Set `forced.reason` to add one; unset passes through.
const forced = vi.hoisted(() => ({
  reason: undefined as { objective: string; purpose: string } | undefined,
}));
vi.mock('../opening-line.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../opening-line.js')>();
  return {
    ...actual,
    partiesOf: (...args: Parameters<typeof actual.partiesOf>) => {
      const parties = actual.partiesOf(...args);
      return forced.reason ? { ...parties, reason: forced.reason } : parties;
    },
  };
});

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

interface Extra {
  recipientName?: string;
  callType?: string;
  fullContext?: boolean;
  background?: string;
  relationship?: string;
  relationshipGroup?: string;
}

const call = (
  objective: string | undefined,
  purpose: string | undefined = 'tell her thanks for breakfast',
  extra: Extra = {}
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

/** What Ferni says after Linda's yes, or undefined when the opener held nothing back. */
const confirmed = (c: ReturnType<typeof call>, env: Record<string, string>) =>
  reasonOnceConfirmed(partiesOf(c, env));

/** The fixed AI disclosure as the opener says it ("it's Ferni, Sam's AI friend"). */
const disclosure = (text: string, parties: ReturnType<typeof partiesOf>): string => {
  const intro = ferniIntro(parties).toLowerCase();
  const at = text.toLowerCase().indexOf(intro);
  expect(at, text).toBeGreaterThan(-1);
  return text.slice(at, at + intro.length).toLowerCase();
};

const MAIN_TO_LINDA =
  "Hi Linda, it's Ferni, Sam's AI friend. Sam asked me to check in on you. Is now an okay time?";
const ASK_LINDA = "Hi, is this Linda? It's Ferni, Sam's AI friend.";
/** Words that would say why Sam called, or what Sam said, before Linda says it's her. */
const REASON_WORDS = /thank|breakfast|lasagna|birthday|give you a call|check in|late|saturday/i;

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

describe("a business call's parties", () => {
  it('carry no reason, flag on or off: the same record as main', () => {
    expect(partiesOf(call('general'), ON)).toHaveProperty('reason');
    for (const objective of OBJECTIVES) {
      for (const callType of CALL_TYPES.filter((t) => t !== 'personal')) {
        for (const recipientName of RECIPIENTS) {
          const c = call(objective, undefined, { callType, recipientName });
          const label = `${objective} ${callType} ${recipientName}`;
          expect(partiesOf(c, ON), label).not.toHaveProperty('reason');
          expect(partiesOf(c, ON), label).toEqual(partiesOf(c, OFF));
        }
      }
    }
  });
});

describe('flag on', () => {
  it('asks a contact saved by name whether it is them, and says nothing of why', () => {
    for (const objective of OBJECTIVES) {
      for (const purpose of [
        'tell her thanks for breakfast',
        'say happy birthday',
        "tell her I'll be late",
        'see if she is free saturday',
        undefined,
      ]) {
        const said = opener(call(objective, purpose), ON);
        expect(said, `${objective} ${purpose}`).toBe(ASK_LINDA);
        expect(said, `${objective} ${purpose}`).not.toMatch(REASON_WORDS);
      }
    }
  });

  it("after Linda's yes, a check-in says main's words", () => {
    expect(confirmed(call('check_in', 'check on her'), ON)).toBe(
      'Sam asked me to check in on you. Is now an okay time?'
    );
  });

  it("after Linda's yes, a short thank-you leads with it, in one sentence", () => {
    expect(confirmed(call('deliver_message', 'tell her thanks for breakfast'), ON)).toBe(
      'Sam wanted me to say thanks for breakfast. Is now an okay time?'
    );
    expect(confirmed(call('general', 'Thank Linda for the lasagna!'), ON)).toBe(
      'Sam wanted me to say thanks for the lasagna. Is now an okay time?'
    );
    expect(confirmed(call('general', 'say thank you'), ON)).toBe(
      'Sam wanted me to say thanks. Is now an okay time?'
    );
  });

  it("after Linda's yes, a birthday wish leads with it", () => {
    for (const purpose of ['say happy birthday', 'wish her a happy birthday']) {
      expect(confirmed(call('general', purpose), ON), purpose).toBe(
        'Sam wanted me to wish you a happy birthday. Is now an okay time?'
      );
    }
  });

  it("after Linda's yes, any other message or general call says Sam asked Ferni to give her a call", () => {
    const giveACall = 'Sam asked me to give you a call. Is now an okay time?';
    expect(confirmed(call('deliver_message', "tell her I'll be late"), ON)).toBe(giveACall);
    expect(confirmed(call('general', 'see if she is free saturday'), ON)).toBe(giveACall);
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
      expect(confirmed(call('deliver_message', purpose), ON), purpose).toBe(
        'Sam asked me to give you a call. Is now an okay time?'
      );
    }
  });

  it('holds nothing back for later where the opener already gave no detail', () => {
    // Someone else may have answered: these openers ask first or say no words of Sam's, and
    // there is no reason line to say after a yes
    const cases = [
      call('deliver_message', undefined, { recipientName: 'mom' }),
      call('deliver_message', undefined, { recipientName: undefined }),
      call('deliver_message', undefined, { callType: 'business' }),
      { ...call('general'), kind: 'family_checkin', openingLine: "Hi Linda, it's Ferni." },
    ];
    for (const c of cases) expect(confirmed(c, ON), JSON.stringify(c)).toBeUndefined();
    for (const objective of OBJECTIVES) expect(confirmed(call(objective), OFF)).toBeUndefined();
  });

  it('a contact saved only as a relation hears no detail until Ferni knows who answered', () => {
    const c = call('deliver_message', 'tell her thanks for breakfast', { recipientName: 'mom' });
    expect(opener(c, ON)).toBe(
      "Hi, is this Sam's mom? It's Ferni, Sam's AI friend. Sam asked me to give you a call. Is now an okay time?"
    );
  });

  it("business, healthcare and restaurant calls keep main's text; other objectives keep main's reason", () => {
    for (const callType of ['business', 'healthcare', 'restaurant']) {
      const c = call('deliver_message', undefined, { callType });
      expect(opener(c, ON), callType).toBe(opener(c, OFF));
    }
    const checkIn = 'Sam asked me to check in on you. Is now an okay time?';
    for (const objective of ['inquiry', 'reschedule', 'cancel', 'new_appointment', 'reservation']) {
      expect(confirmed(call(objective), ON), objective).toBe(checkIn);
    }
    // An older dispatch carries the purpose as its objective: not a known reason, so main's words.
    expect(confirmed(call('tell her thanks for breakfast'), ON)).toBe(checkIn);
  });

  it("the AI disclosure is main's words in every case", () => {
    for (const objective of OBJECTIVES) {
      for (const callType of CALL_TYPES) {
        for (const recipientName of RECIPIENTS) {
          const c = call(objective, undefined, { callType, recipientName });
          const label = `${objective} ${callType} ${recipientName}`;
          const on = opener(c, ON);
          expect(disclosure(on, partiesOf(c, ON)), label).toBe(
            disclosure(opener(c, OFF), partiesOf(c, OFF))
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

// ON_BEHALF_FULL_CONTEXT hands Ferni a background note and who the person is to Sam. That is for
// Ferni to know, never to say: no part of it may reach the opener or the line after the yes.
describe('a full-context note', () => {
  const NOTE = {
    fullContext: true,
    background: 'say thanks for the casserole',
    relationship: 'neighbor',
    relationshipGroup: 'friend',
  };

  it('never reaches the opener or the reason line, flag on or off', () => {
    for (const objective of OBJECTIVES) {
      for (const purpose of ['see if she is free saturday', undefined]) {
        for (const recipientName of RECIPIENTS) {
          const c = call(objective, purpose, { ...NOTE, recipientName });
          for (const env of [ON, OFF]) {
            const label = `${objective} ${purpose} ${recipientName} ${JSON.stringify(env)}`;
            const said = `${opener(c, env)} ${confirmed(c, env) ?? ''}`;
            expect(said, label).not.toMatch(/casserole|neighbor/i);
          }
        }
      }
    }
    // Positive control: the same words as Sam's own request are said after the yes
    expect(confirmed(call('general', NOTE.background, NOTE), ON)).toBe(
      'Sam wanted me to say thanks for the casserole. Is now an okay time?'
    );
  });
});

describe('reasonAfterName', () => {
  it("is main's words with no reason, and the user's words only to someone greeted by name", () => {
    expect(reasonAfterName(undefined, true)).toBe('asked me to check in on you');
    const thanks = { objective: 'deliver_message', purpose: 'tell her thanks for breakfast' };
    expect(reasonAfterName(thanks, true)).toBe('wanted me to say thanks for breakfast');
    expect(reasonAfterName(thanks, false)).toBe('asked me to give you a call');
  });

  it('says a thank-you only when it is the whole request, short, and points at no one', () => {
    const said = (purpose: string) =>
      reasonAfterName({ objective: 'deliver_message', purpose }, true);
    const GIVE_A_CALL = 'asked me to give you a call';
    // Six words after "for" is the longest that is still said; seven is not
    expect(said('tell her thanks for the lovely dinner last Friday night')).toBe(
      'wanted me to say thanks for the lovely dinner last Friday night'
    );
    expect(said('tell her thanks for the lovely dinner at the lake house')).toBe(GIVE_A_CALL);
    // A thank-you inside a longer request is not the whole request, at either end
    expect(said('say thanks and ask if she is free Saturday')).toBe(GIVE_A_CALL);
    expect(said('ask about Saturday and say thanks')).toBe(GIVE_A_CALL);
    // A curly apostrophe reads as the straight one: a pronoun is caught, and the words say it plainly
    expect(said('thank her for everything she’s done')).toBe(GIVE_A_CALL);
    expect(said('tell her thanks for Jo’s cookies')).toBe(
      "wanted me to say thanks for Jo's cookies"
    );
  });
});

// The reply to "Hello?" under CALL_OPENING_AMD is the opener itself, so it carries the same sentence.
describe('the AMD first-reply rule', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('quotes the same opener, and the reason only as the line after their yes', async () => {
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
      const firstReply = /exactly this, and only this:\n\s*"([^"]*)"/.exec(prompt)?.[1];
      expect(firstReply).toBe(ASK_LINDA);
      const afterYes = /Once they say it is, your next words are exactly:\n\s*"([^"]*)"/.exec(
        prompt
      );
      expect(afterYes?.[1]).toBe('Sam wanted me to say thanks for breakfast. Is now an okay time?');
      expect(prompt).toContain("Until they say so, say nothing about why you're calling");
      expect(prompt).not.toContain('Sam asked me to check in on you');
      // The confirm rule comes before the bullet that says why, or the model reads that first
      const confirmAt = prompt.indexOf('The opener only asks whether this is Linda');
      expect(confirmAt).toBeGreaterThan(-1);
      expect(confirmAt).toBeLessThan(
        prompt.indexOf("- After they respond, say why you're calling")
      );
    } finally {
      clearOutboundCallContext('session-4470');
    }
  });

  it('a named family check-in keeps its own opener and gets no line for after a yes', async () => {
    vi.stubEnv('CALL_OPENING_AMD', 'on');
    vi.stubEnv('OPENER_SAYS_THE_REASON', 'on');
    const { outboundCallContextBuilder, setOutboundCallContext, clearOutboundCallContext } =
      await import('../../../intelligence/context-builders/external/outbound-call-context.js');
    const openingLine = "Good morning Linda, it's Ferni. Sam asked me to check in on you.";
    const live = {
      recipientName: 'Linda',
      userName: 'Sam',
      callId: 'call-4470-checkin',
      recipientPhone: '+15555550142',
      callType: 'personal' as const,
      objective: 'general',
      purpose: 'tell her thanks for breakfast',
      script: '',
      complianceScript: '',
      mustConfirm: [],
      mustNotDo: [],
      informationToGather: [],
      originalSessionId: '',
      kind: 'family_checkin' as const,
      openingLine,
    };
    // The opener detects a dispatched line; the reason line must use the same test
    expect(outboundOpener(partiesOf(live, ON))).toBe(openingLine);
    expect(reasonOnceConfirmed(partiesOf(live, ON))).toBeUndefined();
    setOutboundCallContext('session-4470-checkin', live);
    try {
      const injections = await outboundCallContextBuilder.build({
        services: { sessionId: 'session-4470-checkin' },
      } as never);
      const prompt = injections.map((i) => i.content).join('\n');
      expect(prompt).not.toContain('Once they say it is');
      expect(prompt).not.toContain('Sam wanted me to');
    } finally {
      clearOutboundCallContext('session-4470-checkin');
    }
  });
});

/**
 * A recording that AMD missed (lane review, 2026-12-05): the call prompt's own voicemail rule
 * asked for "the gist" on every call, so a mid-call voicemail said why Sam called with the flag
 * on, though voicemailInstructions holds it back. Flag on and personal: who, for whom, call back.
 */
describe('the mid-call voicemail rule', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const MAIN_RULE =
    "Voicemail is usually detected before you speak. If you still realize mid-call that you're\n" +
    'talking to a recording, leave ONE short, warm message (under 20 seconds): who you are, that\n' +
    "you're calling for Sam, the gist, and that they can just call or text\n" +
    'Sam. No questions to a recording. Then call endCall with "voicemail_left".';

  /** The prompt's "### Voicemail" section for one call, built by the real context builder. */
  async function voicemailSection(
    env: Record<string, string>,
    extra: {
      callType?: 'personal' | 'business' | 'healthcare' | 'restaurant';
      kind?: 'on_behalf' | 'family_checkin';
    } = {}
  ): Promise<string> {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const { outboundCallContextBuilder, setOutboundCallContext, clearOutboundCallContext } =
      await import('../../../intelligence/context-builders/external/outbound-call-context.js');
    const sessionId = `session-vm-${extra.callType ?? 'personal'}-${extra.kind ?? 'on_behalf'}`;
    setOutboundCallContext(sessionId, {
      recipientName: 'Linda',
      userName: 'Sam',
      callId: `call-${sessionId}`,
      recipientPhone: '+15555550142',
      callType: extra.callType ?? 'personal',
      objective: 'deliver_message',
      purpose: 'tell her thanks for breakfast',
      // The script carries the purpose for a live listener, as the script builder writes it
      script:
        '### Your Objective\nSam asked me to pass along a message. tell her thanks for breakfast.',
      complianceScript: '',
      mustConfirm: [],
      mustNotDo: [],
      informationToGather: [],
      originalSessionId: '',
      kind: extra.kind ?? 'on_behalf',
    });
    try {
      const injections = await outboundCallContextBuilder.build({
        services: { sessionId },
      } as never);
      const prompt = injections.map((i) => i.content).join('\n');
      const section = /### Voicemail\n([\s\S]*?)\n\n###/.exec(prompt)?.[1];
      expect(section, 'the prompt has a voicemail section').toBeDefined();
      return section ?? '';
    } finally {
      clearOutboundCallContext(sessionId);
    }
  }

  it('flag on, personal call: who is calling, for whom, call or text back, and no purpose', async () => {
    const rule = await voicemailSection(ON);
    expect(rule).not.toContain('the gist');
    // The whole section, not paragraph by paragraph: nothing of the script or its purpose
    for (const token of ['breakfast', 'pass along a message', 'Your Objective']) {
      expect(rule).not.toContain(token);
    }
    expect(rule).toContain('Sam asked you to call, and that they can call or text Sam back');
    expect(rule).toContain(
      'Nothing about why Sam called or anything Sam said, the script above included'
    );
    expect(rule).toContain('Then call endCall with "voicemail_left".');
    // A family check-in's voicemail holds its purpose back the same way
    expect(await voicemailSection(ON, { kind: 'family_checkin' })).toBe(rule);
  });

  it("flag off, or a business, healthcare or restaurant call: main's rule, word for word", async () => {
    expect(await voicemailSection(OFF)).toBe(MAIN_RULE);
    expect(await voicemailSection(ON, { callType: 'business' })).toBe(MAIN_RULE);
    expect(await voicemailSection(ON, { callType: 'healthcare' })).toBe(MAIN_RULE);
    expect(await voicemailSection(ON, { callType: 'restaurant' })).toBe(MAIN_RULE);
  });

  // The rule's own `personal` check, with a reason forced onto every call's parties
  it("a business call keeps main's rule even when its parties carry a reason", async () => {
    forced.reason = { objective: 'deliver_message', purpose: 'tell her thanks for breakfast' };
    try {
      // Control: the forced reason reaches the builder (a personal call, flag off, holds back)
      expect(await voicemailSection(OFF)).not.toBe(MAIN_RULE);
      expect(await voicemailSection(ON, { callType: 'business' })).toBe(MAIN_RULE);
      expect(await voicemailSection(ON, { callType: 'healthcare' })).toBe(MAIN_RULE);
      expect(await voicemailSection(ON, { callType: 'restaurant' })).toBe(MAIN_RULE);
    } finally {
      forced.reason = undefined;
    }
  });
});
