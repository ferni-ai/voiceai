/**
 * CONTACT_NAME_AS_SAID (#4471): what Sam is told about a call to a contact saved as
 * "my mom" says "your mom", in Ferni's own words, never "my mom" echoed back. Main:
 * "I got my mom's voicemail". Real path: buildCallOutcome (the outcome every report
 * carries: live, push, email, While You Were Away) and the follow-up wording the
 * reports share (call-follow-up). Fictional people (Sam, Linda).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCallOutcome } from '../on-behalf-call-lifecycle.js';
import { buildOnBehalfDispatch } from '../../../services/outreach/on-behalf-dispatch.js';
import type {
  CallTranscriptTurn,
  SuperhumanCallResult,
} from '../../../services/outreach/call-transcript-intelligence.js';
import type { CallOutcome } from '../../../tools/domains/telephony/types.js';
import {
  retryOfferLine,
  spokenOutcome,
} from '../../../services/background-agents/call-follow-up/index.js';
import type { CallDisposition } from '../call-control.js';

const callTo = (name: string) =>
  buildOnBehalfDispatch({
    callId: 'call-sam-mom',
    requester: {
      userId: 'sam-uid',
      name: 'Sam',
      timezone: 'America/Denver',
      originalSessionId: 'sam-app-call',
    },
    contact: { name, phone: '+15555550100' },
    purpose: 'check in on her',
    objective: 'check_in',
    callType: 'personal',
  });

/** Every outcome Ferni words itself, without the call's analysis. */
const outcomesFor = (name: string): string[] => {
  const call = callTo(name);
  const by = (d: CallDisposition, spoken = false): string =>
    buildCallOutcome(call, [], null, d, Infinity, spoken).outcome;
  return [
    by('voicemail_left', true),
    by('voicemail_left', false),
    by('unreachable'),
    by('wrong_number'),
    by('refused'),
    buildCallOutcome(call, null, null).outcome,
    buildCallOutcome(call, [], null).outcome,
  ];
};

const heard: CallTranscriptTurn[] = [
  { role: 'agent', content: "Hi, it's Ferni, calling for Sam." },
  { role: 'recipient', content: 'Oh lovely. Tell him I love him and come for dinner.' },
];
const analysis = (): SuperhumanCallResult => ({
  transcript: { callId: 'c', contactName: 'my mom', turns: heard, duration: 90, capturedAt: '' },
  friendlyReport: 'She sounded happy and wants you over for dinner.',
  insights: {
    summary: 'She wants Sam over for dinner.',
    detailedSummary: 'She sounded happy.',
    keyPoints: [],
    emotionalTone: { recipientMood: 'happy', overallSentiment: 'positive', notableEmotions: [] },
    actionItems: [],
    messagesForUser: ['she loves you'],
    callbackRequested: false,
    callbackDetails: '',
    relationshipSignals: [],
    topicsMentioned: [],
    objectiveAchieved: true,
    callQuality: 'good',
  },
});

const missed = (status: CallOutcome['status'], more: Partial<CallOutcome> = {}): CallOutcome => ({
  callId: 'call-sam-mom',
  status,
  objectiveAchieved: false,
  outcome: 'No answer',
  retryOffered: true,
  ...more,
});

afterEach(() => vi.unstubAllEnvs());

describe('CONTACT_NAME_AS_SAID on: the outcome Sam is told', () => {
  it('a contact saved as "my mom" is "your mom" in every outcome Ferni words', () => {
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'off');
    // Main echoes it back, so the claim below can fail.
    expect(outcomesFor('my mom').join('\n')).toMatch(/\bmy mom\b/);

    vi.stubEnv('CONTACT_NAME_AS_SAID', 'on');
    const outcomes = outcomesFor('my mom');
    for (const said of outcomes) {
      expect(said).not.toMatch(/\bmy mom\b/i);
      expect(said).toMatch(/\byour mom\b/i);
    }
    expect(outcomes[0]).toMatch(/^I got your mom's voicemail/);
    expect(outcomes[4]).toMatch(/^Your mom picked up/);
  });

  it('what she asked to pass on is "Your mom said: ..."', () => {
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'on');
    const outcome = buildCallOutcome(callTo('my mom'), heard, analysis(), 'completed', 90);
    expect(outcome.actionItems).toContain('Your mom said: she loves you');
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'off');
    const main = buildCallOutcome(callTo('my mom'), heard, analysis(), 'completed', 90);
    expect(main.actionItems).toContain('my mom said: she loves you');
  });

  it('a named contact keeps the name', () => {
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'on');
    for (const said of outcomesFor('Linda Lee')) expect(said).toContain('Linda Lee');
  });
});

describe('CONTACT_NAME_AS_SAID on: whose relative, as Sam hears it', () => {
  it('"Sam\'s mom" on Sam\'s call is "your mom"; "Jake\'s mom" stays as saved', () => {
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'off');
    for (const said of outcomesFor("Sam's mom")) expect(said).toContain("Sam's mom"); // main

    vi.stubEnv('CONTACT_NAME_AS_SAID', 'on');
    for (const said of outcomesFor("Sam's mom")) {
      expect(said).not.toContain("Sam's mom");
      expect(said).toMatch(/\byour mom\b/i);
    }
    expect(outcomesFor("Sam's mom")[2]).toMatch(/^I couldn't reach your mom;/);
    for (const said of outcomesFor("Jake's mom")) {
      expect(said).toContain("Jake's mom");
      expect(said).not.toMatch(/\byour mom\b/i);
    }
  });
});

describe('CONTACT_NAME_AS_SAID on: the follow-up words every report shares', () => {
  // These take the environment as a parameter: both flags are read from it.
  const on = { CALLBACK_MEANS_ASKED: 'on', CONTACT_NAME_AS_SAID: 'on' };
  const off = { CALLBACK_MEANS_ASKED: 'on', CONTACT_NAME_AS_SAID: 'off' };

  it('a missed call is "Your mom didn\'t pick up." and the retry asks about "your mom"', () => {
    const said = (env: typeof on): string =>
      spokenOutcome(missed('no_answer'), 'my mom', env).outcome;
    expect(said(off)).toBe("my mom didn't pick up.");
    expect(said(on)).toBe("Your mom didn't pick up.");
    expect(retryOfferLine({ name: 'my mom' }, { retryOffered: true }, '', on)).toBe(
      'Want me to try again later, or would you rather call your mom yourself?'
    );
  });

  it('a voicemail re-worded by a later report keeps the same words', () => {
    const env = on;
    const once = spokenOutcome(missed('voicemail', { voicemailLeft: true }), 'my mom', env);
    expect(once.outcome).toBe("I got your mom's voicemail, so I left a warm message from you.");
    const tomorrow = { ...once, outcome: `${once.outcome} I'll try again tomorrow.` };
    // The stored request still says "my mom": the reader's re-word must not drop "tomorrow".
    expect(spokenOutcome(tomorrow, 'my mom', env)).toBe(tomorrow);
  });
});

describe('CONTACT_NAME_AS_SAID off', () => {
  it("every outcome is main's, byte for byte", () => {
    for (const name of ['my mom', 'Mom', 'Linda Lee']) {
      const unset = outcomesFor(name);
      vi.stubEnv('CONTACT_NAME_AS_SAID', 'off');
      expect(outcomesFor(name), name).toEqual(unset);
      vi.unstubAllEnvs();
    }
    expect(outcomesFor('my mom')[2]).toBe(
      "I couldn't reach my mom; their voicemail wasn't taking messages. Want me to try again later?"
    );
  });
});
