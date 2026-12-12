/**
 * Personalized outreach logs contact ids and the channel, never the contact's name (#4978): when the
 * LLM writes a message, and when a batch message is sent.
 *
 * Both run for real with a fictional contact. Mocked: the logger (it records), the LLM, sending,
 * the contact store and Firestore (absent, so no history is saved).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LoggedLine } from '../../../tests/helpers/log-recorder.js';
import { fieldsOf, linesNaming } from '../../../tests/helpers/log-recorder.js';
import type { OutreachContext, PersonalizedMessage } from '../types.js';

const h = vi.hoisted(() => ({ lines: [] as LoggedLine[] }));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const { recordingLogger } = await import('../../../tests/helpers/log-recorder.js');
  const logger = recordingLogger(h.lines);
  return {
    ...(await importOriginal<object>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});
vi.mock('../../llm-utils.js', () => ({
  callLLM: async () => 'Marisol! Saw the lake photos, so good. Dinner soon?',
}));
vi.mock('../../communication-service.js', () => ({
  sendSMS: vi.fn(async () => 'sent'),
  sendEmail: vi.fn(async () => 'sent'),
}));
vi.mock('../contact-relationship-service.js', () => ({
  getContact: vi.fn(async () => null),
  getContacts: vi.fn(async () => []),
  recordInteraction: vi.fn(async () => undefined),
}));
vi.mock('@google-cloud/firestore', () => ({
  Firestore: class {
    constructor() {
      throw new Error('no Firestore in tests');
    }
  },
}));

const { generatePersonalizedMessageLLM, sendBatchMessages } =
  await import('../personalized-outreach.js');

const NAME = 'Marisol Quenby';

beforeEach(() => {
  h.lines.length = 0;
});

describe('personalized outreach: no contact name in its logs (#4978)', () => {
  it('a message written by the LLM is logged with the contact id, never the name', async () => {
    const context = {
      contact: {
        id: 'contact-7',
        userId: 'owner-1',
        name: NAME,
        aliases: [],
        channels: [],
        preferredChannel: 'text',
        relationship: 'friend',
        groups: [],
        importantDates: [],
        interests: ['lake swimming'],
        recentTopics: [],
        sharedMemories: [],
        sensitiveTopics: [],
      },
      lastContactedDays: 12,
      recentTopicsDiscussed: [],
      sharedExperiences: [],
      occasion: 'just_because',
      upcomingDates: [],
      theirInterests: ['lake swimming'],
      theirChallenges: [],
      insideJokes: [],
      tone: 'warm',
    } as unknown as OutreachContext;

    const message = await generatePersonalizedMessageLLM(context);

    expect(message).toContain('Marisol');
    expect(fieldsOf(h.lines, 'Generated message via LLM')).toEqual({ contactId: 'contact-7' });
    expect(linesNaming(h.lines, NAME.split(' '))).toEqual([]);
  });

  it('a sent batch message is logged with the contact id and channel, never the name', async () => {
    const msg = {
      contactId: 'contact-7',
      contactName: NAME,
      message: 'Thinking of you this week.',
      channel: 'sms',
      channelValue: '+12025550177',
      occasion: 'just_because',
      personalizationNotes: [],
      approved: true,
      sent: false,
    } as unknown as PersonalizedMessage;

    const result = await sendBatchMessages('owner-1', [msg]);

    expect(result.stats.sent).toBe(1);
    expect(fieldsOf(h.lines, 'Message sent')).toEqual({ contactId: 'contact-7', channel: 'sms' });
    expect(linesNaming(h.lines, NAME.split(' '))).toEqual([]);
  });
});
