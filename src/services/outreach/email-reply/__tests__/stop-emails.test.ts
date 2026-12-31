/** What counts as asking for no more emails, and what is only a story about them. */
import { describe, expect, it } from 'vitest';
import { asksToStop } from '../stop-emails.js';

describe('asksToStop', () => {
  it.each([
    'Unsubscribe',
    'stop',
    'STOP!',
    'I want to unsubscribe',
    "I'd like to unsubscribe from these emails, please",
    'Please take me off your list',
    'Can you take me off this mailing list?',
    'remove me',
    'Hi Ferni, please remove me from your list. Thanks',
    'Hi Ferni.\nPlease stop emailing me.',
    'Don’t email me again',
    'please do not contact me anymore',
    'No more emails please!',
    'opt out',
  ])('"%s" asks to stop', (text) => {
    expect(asksToStop(text)).toBe(true);
  });

  it.each([
    'My boss will not stop emailing me at night',
    'I told him to stop. He did not.',
    'I told my boss, no more emails, please',
    'I want to unsubscribe from the gym',
    'They want to remove me from the team',
    'Remove me from the group chat, I said',
    'It went well!',
  ])('"%s" does not', (text) => {
    expect(asksToStop(text)).toBe(false);
  });
});
