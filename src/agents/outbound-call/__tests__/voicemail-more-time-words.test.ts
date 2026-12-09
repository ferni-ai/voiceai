/**
 * CALL_VOICEMAIL_THEIR_WORDS (#4824 and its follow-up): more time words that still got
 * "nothing urgent" after #4823, one row per shape, and no-clock look-alikes that must keep it.
 * The #4823 shapes are in voicemail-soft-time-words.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { voicemailInstructions } from '../call-opening.js';
import type { OutboundParties } from '../../../services/outreach/opening-line.js';

const linda: OutboundParties = { recipientName: 'Linda', sponsorName: 'Sam', personal: true };
const NOT_URGENT = "- That it's nothing urgent.";
const flagOn = (purpose: string, objective: string) =>
  voicemailInstructions(linda, purpose, { objective });

const SHAPES: Array<[shape: string, requests: string[]]> = [
  ['next week', ['see her next week', 'the trip is next week']],
  ['this weekend', ['brunch this weekend', 'come by this weekend']],
  [
    'end of day',
    ['send it by end of day', 'need an answer by the end of the day', 'call back by EOD'],
  ],
  ['in the morning', ['call her in the morning', "she'll hear back in the morning"]],
  ['next weekend', ['visit her next weekend', 'the party is next weekend']],
  ['this week', ['see her this week', 'drop the keys off sometime this week']],
  // "first thing" counts only with a time after it, and each such time is a time word already
  [
    'first thing, with a time after it',
    ['call first thing in the morning', 'do it first thing tomorrow', 'see her first thing Monday'],
  ],
];

describe('flag on, check-in or no stated aim: these time words are not "nothing urgent"', () => {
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

describe('look-alikes with no clock still get "nothing urgent"', () => {
  it.each([
    'tell her the sooner the better is a joke between us',
    'say she was the soonest to reply to the invite',
    'thank Mrs. Noonan for the pie',
    'ask how Monterey was',
    'by the way, thank her for the book',
    'tell her the team won by a mile',
    'tell her at the end of the day family comes first',
    'tell her the first thing I noticed was her smile',
    'tell her the first thing I wanted to say is thank you',
    "say first thing's first, congrats on the new job",
    'ask about the weekly book club',
    // each pins a word boundary or a lead word on one pattern above
    'tell her about the next weekly newsletter',
    'tell her this weekly call means a lot',
    'say hi to Theodore',
    'ask about her weekend plans',
    "tell her I'm not a morning person",
  ])('"%s"', (request) => {
    expect(flagOn(request, 'check_in')).toContain(NOT_URGENT);
  });
});
