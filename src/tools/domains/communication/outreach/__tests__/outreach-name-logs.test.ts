/**
 * reachOut and its message crafting log ids, the channel and lengths, never the contact's name or
 * the name the caller asked for (#4978).
 *
 * Through the raw reachOut tool (the confirm is not under test) and the real message crafting, with
 * a fictional contact. The conversation call is a stand-in that throws, so the run, the crafted
 * message and the failure are all logged; a second row makes the contact lookup throw, so its
 * warning is logged. Mocked: the logger (it records), contacts, the LLM (it
 * writes the contact's first name into the message, as a real one would), the remembered-topics
 * read, the consent check (not under test) and the call.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LoggedLine } from '../../../../../tests/helpers/log-recorder.js';
import { fieldsOf, linesNaming } from '../../../../../tests/helpers/log-recorder.js';

const h = vi.hoisted(() => ({
  lines: [] as LoggedLine[],
  first: 'Marisol',
  last: 'Quenby',
}));

vi.mock('../../../../../utils/safe-logger.js', async (importOriginal) => {
  const { recordingLogger } = await import('../../../../../tests/helpers/log-recorder.js');
  const logger = recordingLogger(h.lines);
  return {
    ...(await importOriginal<object>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});
vi.mock('../../../../../utils/consent-port.js', async (orig) => ({
  ...(await orig<typeof import('../../../../../utils/consent-port.js')>()),
  thirdPartyRefusal: async () => null,
}));
vi.mock('../../../../../services/contacts/contact-relationship-service.js', () => ({
  searchContacts: vi.fn(async () => [
    { id: 'contact-7', name: `${h.first} ${h.last}`, phone: '+12025550177', topics: [] },
  ]),
  recordInteraction: vi.fn(async () => undefined),
}));
vi.mock('../remembered-contact-context.js', () => ({
  rememberedContactContext: async () => ({ recentTopics: [], pendingFollowUp: undefined }),
}));
vi.mock('../../../../../services/llm-utils.js', () => ({
  callLLM: async () => `${h.first}, been thinking about you. Coffee this week?`,
}));
vi.mock('../../../../../services/outreach/conversational-calls.js', () => ({
  makeConversationalCall: async () => {
    throw new Error('line unavailable');
  },
}));

const { createUnifiedOutreachTool } = await import('../unified-outreach.js');
const { searchContacts } =
  await import('../../../../../services/contacts/contact-relationship-service.js');

beforeEach(() => {
  h.lines.length = 0;
});

describe('reachOut: no contact name in its logs (#4978)', () => {
  it('a conversation call that fails logs the contact id, channel and lengths, never the name', async () => {
    const tool = createUnifiedOutreachTool({
      userId: 'owner-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    });
    const out = await tool.execute(
      {
        contact: `${h.first} ${h.last}`,
        purpose: `check in with ${h.first} about the move`,
        preferredChannel: 'conversation',
      },
      { toolCallId: 'r1' }
    );

    // The run reached the call and failed there, and the reply still names the contact.
    expect(String(out)).toContain(h.first);
    expect(fieldsOf(h.lines, '🤝 Outreach initiated')).toEqual(
      expect.objectContaining({ userId: 'owner-1', preferredChannel: 'conversation' })
    );
    expect(fieldsOf(h.lines, 'Crafted personalized message')).toEqual(
      expect.objectContaining({ messageLength: expect.any(Number) })
    );
    expect(fieldsOf(h.lines, '🤝 Executing personalized outreach')).toEqual(
      expect.objectContaining({ channel: 'conversation', contactId: 'contact-7' })
    );
    expect(fieldsOf(h.lines, 'Outreach failed')).toEqual(
      expect.objectContaining({ channel: 'conversation', contactId: 'contact-7' })
    );
    expect(linesNaming(h.lines, [h.first, h.last])).toEqual([]);
  });

  it('a contact lookup that throws logs the error, never the name the caller asked for', async () => {
    vi.mocked(searchContacts).mockRejectedValueOnce(new Error('contacts store unavailable'));
    const tool = createUnifiedOutreachTool({
      userId: 'owner-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    });
    const out = await tool.execute(
      {
        contact: `${h.first} ${h.last}`,
        purpose: 'say happy birthday',
        preferredChannel: 'conversation',
      },
      { toolCallId: 'r2' }
    );

    // The lookup failed and the input is no phone or email, so the run stops at "not found".
    expect(String(out)).toContain('in your contacts');
    expect(fieldsOf(h.lines, 'Contact lookup failed')).toEqual(
      expect.objectContaining({ error: expect.stringContaining('contacts store unavailable') })
    );
    expect(linesNaming(h.lines, [h.first, h.last])).toEqual([]);
  });
});
