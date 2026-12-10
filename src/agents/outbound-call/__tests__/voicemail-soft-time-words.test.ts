/**
 * CALL_VOICEMAIL_THEIR_WORDS (#4756): a check-in or a call with no stated aim
 * says "nothing urgent" only when the user's words carry no clock. These are the
 * soft time words that still got it: one row per shape, the request named in the
 * issue first. The flag-off message is main's and is pinned in call-opening.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { voicemailInstructions } from '../call-opening.js';
import type { OutboundParties } from '../../../services/outreach/opening-line.js';

const linda: OutboundParties = { recipientName: 'Linda', sponsorName: 'Sam', personal: true };
const NOT_URGENT = "- That it's nothing urgent.";
const flagOn = (purpose: string, objective: string) =>
  voicemailInstructions(linda, purpose, { objective });

const SHAPES: Array<[shape: string, requests: string[]]> = [
  ['weekday', ['see her Friday', 'lunch on Tuesday', 'the party is Saturday']],
  ['part of the day', ['lunch this afternoon', 'coffee this morning', 'drinks this evening']],
  ['noon or midnight', ['meet at noon', 'the train leaves at midnight', 'call by midday']],
  [
    'relative time',
    [
      'call her in an hour',
      'leaving in 20 minutes',
      'there in a couple of hours',
      'back in half an hour',
      'done in two hrs',
    ],
  ],
  ['soon', ['see you soon']],
  ['short spelling', ['dinner tmrw', 'pick up the cake tmr', 'still on for tonite']],
  ['by, before or until an hour', ['be home by 6', 'call before 5:30', 'the shop is open until 9']],
];

describe('flag on, check-in or no stated aim: soft time words are not "nothing urgent"', () => {
  it.each(SHAPES)('%s', (shape, requests) => {
    for (const request of requests) {
      for (const objective of ['check_in', 'general']) {
        expect(flagOn(request, objective), `${shape}: "${request}" (${objective})`).not.toContain(
          'nothing urgent'
        );
      }
    }
  });
});

describe('words with no clock still get "nothing urgent"', () => {
  it.each([
    'ask how the wedding went',
    'thank her for the sunflowers',
    'tell her the saturated photos look great',
    'say thanks for being in our corner',
    'tell her the shop changed its hours',
    'say the minutes from the meeting were helpful',
    'thank her for standing by me',
    'check in on Linda',
  ])('"%s"', (request) => {
    expect(flagOn(request, 'check_in')).toContain(NOT_URGENT);
  });
});
