/**
 * A text the crisis screen answered is saved with a mark, in the same write as its words, so a
 * later call is never shown it as ordinary chat (services/outreach/recent-chat.ts).
 */
import { beforeEach, expect, it, vi } from 'vitest';

import type { ThreadMessage } from '../types.js';

const saved = vi.hoisted((): ThreadMessage[] => []);
vi.mock('../thread-persistence.js', () => ({
  saveThread: async () => undefined,
  loadThread: async () => null,
  loadActiveThread: async () => null,
  saveMessage: async (_userId: string, message: ThreadMessage) => {
    saved.push(message);
    return true;
  },
  loadMessages: async () => [],
}));

const { handleInboundSMS } = await import('../inbound-router.js');

beforeEach(() => {
  saved.length = 0;
});

it.each([
  [true, true],
  [false, undefined],
])('answered as a crisis: %s, the saved mark is %s', async (answered, mark) => {
  const text = 'I gave Biscuit to my sister';
  await handleInboundSMS(`uid-mark-${answered}`, '+15550100000', text, false, false, answered);
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]?.content).toBe(text);
  expect(saved[0]?.metadata?.crisisAnswered).toBe(mark);
});
