/**
 * The crisis read on every reply and EMAIL_REPLY's rules, with the crisis read, the model and the stores faked.
 * Fictional people only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SMS_CRISIS_REPLY } from '../../sms-crisis-screen.js';
import { SMS_AFTER_CRISIS_REPLY, SMS_AI_REMINDER } from '../../sms-reply/sms-reply-text.js';

const readTypedMessageForCrisis = vi.hoisted(() => vi.fn());
vi.mock('../../../../agents/personas/crisis-gate-text.js', () => ({ readTypedMessageForCrisis }));
const { answerReply, screenReply } = await import('../answer-reply.js');

const NOW = new Date('2026-12-28T12:00:00.000Z');
const daysAgo = (n: number): Date => new Date(NOW.getTime() - n * 24 * 3600_000);
const reads = {
  lastCrisisAt: vi.fn(),
  recall: vi.fn(),
  identity: vi.fn(),
  generate: vi.fn(),
  reserveReply: vi.fn(),
  stopEmails: vi.fn(),
};
const answer = async (text: string, extra: object = {}): ReturnType<typeof answerReply> => {
  const base = { userId: 'uid-sam', personaId: 'ferni', held: false, earlier: [], answersToday: 0 };
  return answerReply({ ...base, text, ...extra }, reads, NOW);
};

beforeEach(() => {
  vi.resetAllMocks();
  reads.recall.mockResolvedValue({ note: 'Sam has a dog, Biscuit.', count: 1 });
  reads.identity.mockResolvedValue('You are Ferni.');
  reads.generate.mockResolvedValue('That sounds great.\n\nHow is Biscuit?');
  reads.reserveReply.mockResolvedValue(true);
});

describe('screenReply', () => {
  const screen = async (text: string, held = false): ReturnType<typeof screenReply> =>
    screenReply({ text, held, earlier: [{ from: 'agent', text: 'How are you?' }] });

  it('gives the crisis reply of a text, with what was said before in view', async () => {
    readTypedMessageForCrisis.mockResolvedValue({ action: 'replace', reply: 'x' });
    expect(await screen('unsubscribe')).toEqual({ crisisReply: SMS_CRISIS_REPLY });
    expect(readTypedMessageForCrisis).toHaveBeenCalledWith('unsubscribe', [
      { from: 'agent', text: 'How are you?' },
    ]);
    expect((await screen('unsubscribe', true)).crisisReply).toBe(
      `${SMS_CRISIS_REPLY}\n\n${SMS_AI_REMINDER}`
    );
  });

  it('passes guidance on for the answer, and says nothing of an ordinary email', async () => {
    readTypedMessageForCrisis.mockResolvedValue({ action: 'guide', guidanceNote: '(Ask.)' });
    expect(await screen('I am so tired')).toEqual({ guidanceNote: '(Ask.)' });
    readTypedMessageForCrisis.mockResolvedValue({ action: 'pass', message: '' });
    expect(await screen('It went well!')).toEqual({});
  });
});

describe('answerReply', () => {
  it("answers in the model's words, from who they wrote to and what he remembers", async () => {
    const earlier = [{ from: 'agent', text: 'How did it go?' }];
    expect(await answer('It went well!', { earlier })).toEqual({
      text: 'That sounds great.\n\nHow is Biscuit?',
    });
    const [system, contents] = reads.generate.mock.lastCall ?? [];
    expect(system).toMatch(/^You are Ferni\.[\s\S]+Sam has a dog, Biscuit\.$/);
    expect(contents).toBe(
      'Messages so far:\nYou: How did it go?\n\nThey email you now:\nIt went well!'
    );
  });

  it('puts crisis guidance last, always carries 988, and no limit holds it back', async () => {
    const guidanceNote = '(Ask gently.)';
    reads.reserveReply.mockResolvedValue(false);
    expect(await answer('I am so tired', { guidanceNote, answersToday: 9 })).toMatchObject({
      text: expect.stringMatching(/^That sounds great\.[\s\S]+call or text 988 anytime\.$/),
    });
    expect(reads.generate.mock.lastCall?.[1]).toMatch(/\(Ask gently\.\)$/);
    reads.generate.mockResolvedValue('');
    expect(await answer('I am so tired', { guidanceNote })).toEqual({
      text: SMS_AFTER_CRISIS_REPLY,
    });
  });

  it('answers with the fixed reply for 14 days after a crisis, then with the model', async () => {
    reads.lastCrisisAt.mockResolvedValue(daysAgo(13));
    expect(await answer('hi')).toEqual({ text: SMS_AFTER_CRISIS_REPLY });
    expect(reads.generate).not.toHaveBeenCalled();
    reads.lastCrisisAt.mockResolvedValue(daysAgo(14));
    expect(await answer('hi')).toEqual({ text: 'That sounds great.\n\nHow is Biscuit?' });
  });

  it.each(['Unsubscribe', 'stop', 'Hi Ferni.\nPlease stop emailing me.', 'No more emails please!'])(
    '"%s" turns emails off and gets no answer',
    async (text) => {
      expect(await answer(text)).toEqual({ silent: 'opted_out' });
      expect(reads.stopEmails).toHaveBeenCalledWith('uid-sam');
    }
  );

  it.each(['My boss will not stop emailing me at night', 'I told him to stop. He did not.'])(
    '"%s" is not a request to stop',
    async (text) => {
      expect(await answer(text)).toHaveProperty('text');
      expect(reads.stopEmails).not.toHaveBeenCalled();
    }
  );

  it('goes quiet after five answers in a day, or when the hourly limit says so', async () => {
    expect(await answer('hi', { answersToday: 4 })).toHaveProperty('text');
    expect(await answer('hi', { answersToday: 5 })).toEqual({ silent: 'too_many' });
    reads.reserveReply.mockResolvedValue(false);
    expect(await answer('hi')).toEqual({ silent: 'too_many' });
  });

  it('gives a held caller the care note and the reminder, and recalls nothing', async () => {
    expect(await answer('hi', { held: true })).toEqual({
      text: `That sounds great.\n\nHow is Biscuit?\n\n${SMS_AI_REMINDER}`,
    });
    expect(reads.recall).not.toHaveBeenCalled();
    expect(reads.generate.mock.lastCall?.[0]).not.toContain('Biscuit');
  });

  it('sends nothing when the model wrote nothing', async () => {
    reads.generate.mockResolvedValue(' ');
    expect(await answer('hi')).toEqual({ silent: 'no_answer' });
  });
});
