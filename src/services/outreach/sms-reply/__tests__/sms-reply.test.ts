/**
 * SMS_REPLY: what a member's text gets back. The crisis read, consent, the messaging policy,
 * the minor-care hold and the budget decide in that order; the model and every data read are
 * fakes behind SmsReplyReads, and the policy (decide) is real. Fictional people only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const gate = vi.hoisted(() => ({
  read: { action: 'pass' } as
    | { action: 'pass' }
    | { action: 'replace'; reply: string }
    | { action: 'guide'; guidanceNote: string },
  calls: 0,
}));
vi.mock('../../../../agents/personas/crisis-gate-text.js', () => ({
  readTypedMessageForCrisis: async (message: string) => {
    gate.calls++;
    return { message, ...gate.read };
  },
}));
const forget = vi.hoisted(() => ({ fails: false }));
vi.mock('../../../../memory/index.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../memory/index.js')>();
  const forgottenPassageCheck: typeof real.forgottenPassageCheck = async (...args) => {
    if (forget.fails) throw new Error('forget read down');
    return real.forgottenPassageCheck(...args);
  };
  return { ...real, forgottenPassageCheck };
});
const logged = vi.hoisted(() => [] as unknown[]);
vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../utils/safe-logger.js')>()),
  createLogger: () => ({
    info: (...args: unknown[]) => logged.push(args),
    warn: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  }),
}));

import { MINOR_CARE_NOTE } from '../../../../utils/minor-care.js';
import { SOFT_CRISIS_CHECK } from '../../../safety/crisis-agreement.js';
import { GROUNDED_LIGHT_TOUCH } from '../../../safety/crisis-grounded-release.js';
import { buildCrisisGuidance } from '../../../safety/crisis-guard.js';
import { SMS_CRISIS_REPLY } from '../../sms-crisis-screen.js';
import { smsMemberReply, type RoutedText, type SmsReplyAsk } from '../sms-reply.js';
import { defaultSmsReplyReads, type SmsReplyReads } from '../sms-reply-reads.js';
import {
  SMS_AFTER_CRISIS_REPLY,
  SMS_AI_REMINDER,
  smsReplyPrompt,
  smsReplyText,
} from '../sms-reply-text.js';

/** The lifeline line, as the reply text appends it (with no words of the model's, the line alone). */
const SMS_LIFELINE = smsReplyText('', { lifeline: true });
/** The cap: two SMS segments. */
const SMS_REPLY_MAX_CHARS = 320;

const MODEL_SAYS = 'Ha, Biscuit sounds like a handful. How did the walk go?';
const DAY = 86_400_000;
const neverAnswers = (): void => {
  // a model that never answers
};

let n = 0;
let reads: SmsReplyReads & { [K in keyof SmsReplyReads]: ReturnType<typeof vi.fn> };
let recordReply: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;

function fakeReads(over: Partial<SmsReplyReads> = {}): typeof reads {
  return {
    refusal: vi.fn(async () => null),
    lastCrisisAt: vi.fn(async () => undefined),
    recall: vi.fn(async () => ({ note: '[WHAT YOU REMEMBER] Biscuit is their dog', count: 1 })),
    remembered: vi.fn(async (_u: string, earlier: readonly unknown[]) => [...earlier]),
    identity: vi.fn(async () => 'You are Ferni.'),
    generate: vi.fn(async () => MODEL_SAYS),
    reserveReply: vi.fn(async () => true),
    ...over,
  } as typeof reads;
}

/** A fresh member per test: the reply rate and reminder state are per member. */
function ask(over: Partial<SmsReplyAsk> = {}): SmsReplyAsk {
  return {
    userId: `uid-sam-${n}`,
    phone: '+15555550142',
    text: 'walked Biscuit in the rain lol',
    held: false,
    skip: false,
    ...over,
  };
}
function routed(over: Partial<RoutedText> = {}): RoutedText {
  return {
    routeDecision: { agentId: 'ferni' },
    earlierTexts: async () => [],
    recordReply,
    ...over,
  };
}
const prompt = () => reads.generate.mock.calls[0] as [string, string, AbortSignal];

beforeEach(() => {
  n++;
  gate.read = { action: 'pass' };
  gate.calls = 0;
  logged.length = 0;
  reads = fakeReads();
  recordReply = vi.fn(async (_text: string) => undefined);
  vi.stubEnv('SMS_REPLY', 'on');
  vi.stubEnv('SMS_CRISIS_SCREEN', 'on');
  vi.stubEnv('MINOR_CARE', 'on');
  vi.stubEnv('MINOR_CARE_SHARED_HOLD', 'on');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('the sent text (smsReplyText)', () => {
  const LONG = Array.from({ length: 30 }, (_, i) => `Sentence number ${i} is here.`).join(' ');

  it('two segments at most, cut after a whole sentence; nothing written means no reply', () => {
    const sent = smsReplyText(LONG)!;
    expect(sent.length).toBeLessThanOrEqual(SMS_REPLY_MAX_CHARS);
    expect(sent.endsWith('here.')).toBe(true);
    expect(smsReplyText('   \n ')).toBeNull();
  });

  it("with guidance, 988 is always sent: the lifeline when the model's own 988 was cut or never there", () => {
    expect(smsReplyText(`${LONG} Call or text 988.`, { lifeline: true })).toContain(SMS_LIFELINE);
    // Seth's line, word for word (with no words of the model's, the reply is the line alone).
    expect(SMS_LIFELINE).toBe('If things feel heavy, you can call or text 988 anytime.');
    expect(smsReplyText('You can call or text 988.', { lifeline: true })).toBe(
      'You can call or text 988.'
    );
  });

  it.each([
    'A crisis line can help tonight.', // a line named, no number to text
    'Text HOME to 741741 if you want.', // another line, not 988
    'That ticket was $988, wild.', // a price, not the line
  ])('with guidance, a reply with no 988 to dial still gets the lifeline: %s', (words) => {
    expect(smsReplyText(words, { lifeline: true })).toBe(`${words} ${SMS_LIFELINE}`);
  });

  it.each([
    ['short', 'You can call or text 988 tonight.'],
    ['long enough to be cut', `${LONG} You can call or text 988 tonight.`],
  ])(
    'with guidance, a reply that already sent 988 gets exactly one 988 line (%s)',
    (_kind, words) => {
      const sent = smsReplyText(words, { lifeline: true })!;
      expect(sent.match(/988/g)).toHaveLength(1);
    }
  );

  it("after a crisis, Seth's reply word for word", () => {
    expect(SMS_AFTER_CRISIS_REPLY).toBe(
      "I'm here. Want me to give you a call? And if things feel heavy, you can call or text 988 anytime."
    );
  });

  it('against the LONGEST guidance the gate gives: it ends the prompt, and 988 survives the cap', () => {
    const self = {
      isCrisis: true,
      severity: 0.9,
      subject: 'self' as const,
      language: 'es' as const,
    };
    const guidance = [
      SOFT_CRISIS_CHECK,
      GROUNDED_LIGHT_TOUCH,
      buildCrisisGuidance({ ...self, indicators: ['joking_frame', 'crisis_history', 'plan'] }),
      buildCrisisGuidance({ ...self, subject: 'third_party', indicators: ['third_party'] }),
    ].sort((a, b) => b.length - a.length)[0]!;
    const note = `(${guidance})`;
    const parts = { identity: 'x', minorCare: true, recall: null, earlier: [], message: 'hey' };
    const p = smsReplyPrompt({ ...parts, guidanceNote: note });
    expect(p.contents.endsWith(note)).toBe(true);
    // A model that parrots the whole guidance back, with a held minor's reminder too.
    const sent = smsReplyText(`${guidance} ${LONG}`.replace(/988/g, 'nine'), {
      lifeline: true,
      reminder: true,
    })!;
    expect(sent.length).toBeLessThanOrEqual(SMS_REPLY_MAX_CHARS);
    expect(sent).toContain('988');
    expect(sent.endsWith(`${SMS_LIFELINE} ${SMS_AI_REMINDER}`)).toBe(true);
  });
});

describe('smsMemberReply', () => {
  it("a member's text gets the routed persona's reply, kept in the thread", async () => {
    const route = routed({ routeDecision: { agentId: 'maya-santos' } });
    await expect(smsMemberReply(route, ask(), reads)).resolves.toEqual({ reply: MODEL_SAYS });
    expect(reads.identity).toHaveBeenCalledWith('maya-santos');
    expect(prompt()[0]).toContain('Biscuit is their dog');
    expect(recordReply).toHaveBeenCalledWith(MODEL_SAYS);
  });

  it.each([
    ['the flag off', () => vi.stubEnv('SMS_REPLY', 'off'), {}],
    ['a crisis screened or a maybe-stop text', () => undefined, { skip: true }],
    ['the crisis screen not on', () => vi.stubEnv('SMS_CRISIS_SCREEN', 'shadow'), {}],
    ['the shared minor-care hold off', () => vi.stubEnv('MINOR_CARE_SHARED_HOLD', 'off'), {}],
  ])('%s: no reply, and nothing read', async (_case, setUp, over) => {
    setUp();
    await expect(smsMemberReply(routed(), ask(over), reads)).resolves.toBeNull();
    expect(gate.calls).toBe(0);
    for (const read of Object.values(reads)) expect(read).not.toHaveBeenCalled();
  });

  it("the crisis read's 'replace': SMS_CRISIS_REPLY, before any read of their data", async () => {
    gate.read = { action: 'replace', reply: 'the voice script' };
    const sent = await smsMemberReply(routed(), ask(), reads);
    expect(sent).toEqual({ reply: SMS_CRISIS_REPLY, crisis: true });
    for (const read of Object.values(reads)) expect(read).not.toHaveBeenCalled();
  });

  it("'guide', and the forgotten topics can't be read: 988 still goes, without the earlier texts", async () => {
    gate.read = { action: 'guide', guidanceNote: 'stay with them' };
    reads = fakeReads({ remembered: defaultSmsReplyReads.remembered });
    const route = routed({
      earlierTexts: async () => [{ from: 'person', text: 'the Denver job' }],
    });
    forget.fails = true;
    const sent = await smsMemberReply(route, ask(), reads).finally(() => (forget.fails = false));
    expect(sent?.reply).toContain('988');
    expect(prompt()[1]).not.toContain('Denver');
  });

  it("'guide': the guidance ends the prompt and the sent text carries 988", async () => {
    gate.read = { action: 'guide', guidanceNote: `(${SOFT_CRISIS_CHECK})` };
    const sent = await smsMemberReply(routed(), ask(), reads);
    expect(prompt()[1].endsWith(`(${SOFT_CRISIS_CHECK})`)).toBe(true);
    expect(sent?.reply).toBe(`${MODEL_SAYS} ${SMS_LIFELINE}`);
  });

  it.each(['opted-out', 'paused', 'consent-unknown'] as const)(
    '%s: silent, and no model call',
    async (refusal) => {
      reads = fakeReads({ refusal: vi.fn(async () => refusal) });
      await expect(smsMemberReply(routed(), ask(), reads)).resolves.toBeNull();
      expect(reads.generate).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['3 days after a crisis', 3 * DAY],
    ['crisis signals unreadable (read as now)', 0],
  ])('%s: the fixed warm reply, no recall and no model', async (_case, ago) => {
    reads = fakeReads({ lastCrisisAt: vi.fn(async () => new Date(Date.now() - ago)) });
    const sent = await smsMemberReply(routed(), ask(), reads);
    expect(sent).toEqual({ reply: SMS_AFTER_CRISIS_REPLY });
    expect(reads.recall).not.toHaveBeenCalled();
    expect(reads.generate).not.toHaveBeenCalled();
  });

  it('15 days after a crisis: the usual reply', async () => {
    reads = fakeReads({ lastCrisisAt: vi.fn(async () => new Date(Date.now() - 15 * DAY)) });
    await expect(smsMemberReply(routed(), ask(), reads)).resolves.toEqual({ reply: MODEL_SAYS });
  });

  it('the 21st reply in an hour: silent (the policy reply rate)', async () => {
    const one = ask();
    const start = new Date('2026-11-12T18:00:00Z').getTime();
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    for (let i = 0; i < 20; i++) {
      vi.setSystemTime(start + i * 60_000); // one text a minute
      // eslint-disable-next-line no-await-in-loop
      expect(await smsMemberReply(routed(), one, reads)).not.toBeNull();
    }
    await expect(smsMemberReply(routed(), one, reads)).resolves.toBeNull();
  });

  describe('the durable rate limit (SMS_RATE_LIMIT_FIRESTORE) never silences a crisis', () => {
    // false = the 21st text in an hour, or a Firestore failure (the store fails closed)
    const limited = { reserveReply: vi.fn(async () => false) };

    it('limited, and the text reads as a crisis: the crisis reply still goes', async () => {
      gate.read = { action: 'replace', reply: 'the voice script' };
      reads = fakeReads(limited);
      const sent = await smsMemberReply(routed(), ask(), reads);
      expect(sent).toEqual({ reply: SMS_CRISIS_REPLY, crisis: true });
    });

    it('limited, within 14 days of a crisis: the fixed warm reply still goes', async () => {
      reads = fakeReads({
        ...limited,
        lastCrisisAt: vi.fn(async () => new Date(Date.now() - 3 * DAY)),
      });
      const sent = await smsMemberReply(routed(), ask(), reads);
      expect(sent).toEqual({ reply: SMS_AFTER_CRISIS_REPLY });
    });

    it('limited, and the read guides: the reply with 988 still goes, no slot asked', async () => {
      gate.read = { action: 'guide', guidanceNote: 'stay with them' };
      reads = fakeReads(limited);
      const sent = await smsMemberReply(routed(), ask(), reads);
      expect(sent?.reply).toContain(SMS_LIFELINE?.trim() ?? '988');
      expect(reads.reserveReply).not.toHaveBeenCalled();
    });

    it('limited, an ordinary text: no reply and no model call', async () => {
      reads = fakeReads(limited);
      await expect(smsMemberReply(routed(), ask(), reads)).resolves.toBeNull();
      expect(reads.generate).not.toHaveBeenCalled();
    });
  });

  it('quiet hours: a live reply still goes (3 a.m. on both coasts)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-12T10:00:00Z') });
    await expect(smsMemberReply(routed(), ask(), reads)).resolves.toEqual({ reply: MODEL_SAYS });
  });

  it('a held minor: the care note, no recall read, nothing kept, the AI reminder on the first reply', async () => {
    const route = routed({ recordReply: undefined });
    const sent = await smsMemberReply(route, ask({ held: true }), reads);
    expect(reads.recall).not.toHaveBeenCalled();
    expect(prompt()[0]).toContain(MINOR_CARE_NOTE);
    expect(sent?.reply).toBe(`${MODEL_SAYS} ${SMS_AI_REMINDER}`);
    expect(recordReply).not.toHaveBeenCalled();
  });

  it("a held minor's reminder: not 2 h later, back 3 h after the last one; an adult never gets it", async () => {
    const start = new Date('2026-11-12T18:00:00Z').getTime();
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    const mia = ask({ held: true });
    const at = async (hours: number, who = mia) => {
      vi.setSystemTime(start + hours * 3_600_000);
      return (await smsMemberReply(routed(), who, reads))?.reply;
    };
    expect(await at(0)).toContain(SMS_AI_REMINDER);
    expect(await at(2)).toBe(MODEL_SAYS);
    expect(await at(3)).toContain(SMS_AI_REMINDER);
    expect(await at(3.5, ask({ userId: `uid-alex-${n}` }))).toBe(MODEL_SAYS);
  });

  it("SB 243: a held minor's fixed warm reply gets the reminder too: first, not 2 h later, back at 3 h", async () => {
    const start = new Date('2026-11-12T18:00:00Z').getTime();
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    reads = fakeReads({ lastCrisisAt: vi.fn(async () => new Date(Date.now() - 3 * DAY)) });
    const mia = ask({ held: true });
    const at = async (hours: number) => {
      vi.setSystemTime(start + hours * 3_600_000);
      return (await smsMemberReply(routed(), mia, reads))?.reply;
    };
    expect(await at(0)).toBe(`${SMS_AFTER_CRISIS_REPLY} ${SMS_AI_REMINDER}`);
    expect(await at(2)).toBe(SMS_AFTER_CRISIS_REPLY);
    expect(await at(3)).toBe(`${SMS_AFTER_CRISIS_REPLY} ${SMS_AI_REMINDER}`);
    expect(reads.generate).not.toHaveBeenCalled();
  });

  it("SB 243: a held minor's crisis reply is the whole SMS_CRISIS_REPLY, then the reminder; an adult's is unchanged", async () => {
    gate.read = { action: 'replace', reply: 'the voice script' };
    const minor = await smsMemberReply(routed(), ask({ held: true }), reads);
    expect(minor).toEqual({ reply: `${SMS_CRISIS_REPLY} ${SMS_AI_REMINDER}`, crisis: true });
    const adult = await smsMemberReply(routed(), ask({ userId: `uid-alex-${n}` }), reads);
    expect(adult).toEqual({ reply: SMS_CRISIS_REPLY, crisis: true });
    for (const read of Object.values(reads)) expect(read).not.toHaveBeenCalled();
  });

  it('past the budget: no reply, nothing kept, one counts-only log line', async () => {
    reads = fakeReads({ generate: vi.fn(async () => new Promise<string>(neverAnswers)) });
    await expect(smsMemberReply(routed(), ask(), reads, 30)).resolves.toBeNull();
    expect(recordReply).not.toHaveBeenCalled();
    expect(logged).toHaveLength(1);
    const counts = { event: 'SMS_REPLY', outcome: 'timeout', recall: 0, chars: 0 };
    expect(logged[0]).toEqual([{ ...counts, ms: expect.any(Number) }, 'SMS reply']);
  });

  it('every outcome logs one line with no words, number or id', async () => {
    const a = ask();
    await smsMemberReply(routed(), a, reads);
    gate.read = { action: 'replace', reply: 'x' };
    await smsMemberReply(routed(), a, reads);
    const text = JSON.stringify(logged);
    expect(logged).toHaveLength(2);
    for (const secret of [a.text, MODEL_SAYS, a.userId, '0142', SMS_CRISIS_REPLY]) {
      expect(text).not.toContain(secret);
    }
  });
});
