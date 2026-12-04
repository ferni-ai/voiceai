/**
 * On-behalf call lifecycle, run inside the agent job that places the call.
 *
 * The dispatch payload carries everything needed to report back (requester,
 * contact, purpose), so the job that heard the call also closes it: when the
 * call starts it opens a transcript, and when the session ends, on any exit
 * path, it reports the outcome to the requester exactly once through
 * captureCallResult (live session, push, email, While You Were Away).
 *
 * The outcome rules are pure and exported for tests; transcript access, the
 * LLM analysis and delivery are injected ports.
 *
 * @module agents/outbound-call/on-behalf-call-lifecycle
 */

import { createLogger } from '../../utils/safe-logger.js';
import type { CallOutcome, OnBehalfCallRequest } from '../../tools/domains/telephony/types.js';
import type {
  CallTranscriptTurn,
  SuperhumanCallResult,
} from '../../services/outreach/call-transcript-intelligence.js';
import {
  onBehalfRequestFromDispatch,
  type OnBehalfDispatch,
} from '../../services/outreach/on-behalf-dispatch.js';
import {
  carriesCrisis,
  crisisCallerLine,
  crisisRead,
  isRiskyCallerText,
  riskyCallerLine,
  screenedCallerText,
} from '../../services/outreach/caller-text.js';
import { isCallFollowthroughEnabled } from '../../services/outreach/call-retry.js';
import { ownerContact, startingInOwnerWords } from '../../utils/contact-as-said.js';
import {
  callbackMeansAskedOn,
  declinedWords,
  retryOffer,
  spokenOutcome,
} from '../../services/background-agents/call-follow-up/index.js';
import { noteCallRefinement } from '../../services/follow-through/index.js';
import {
  isRecordedGreeting,
  takeVoicemailSpoken,
  voicemailWords,
} from '../../services/outreach/voicemail-outcome.js';
import type { CallDisposition } from './call-control.js';
import {
  passAlongDeclined,
  passAlongDeclinedLine,
} from '../../services/outreach/pass-along-declined.js';

const log = createLogger({ module: 'on-behalf-call-lifecycle' });

export interface CallLifecyclePorts {
  /** How Ferni said the call ended when it hung up itself (see call-control). */
  readDisposition: (sessionId: string) => CallDisposition | undefined;
  /** True only when the leave-a-voicemail path played its message (voicemail-outcome noteVoicemailSpoken). */
  readVoicemailSpoken?: (sessionId: string) => boolean;
  /** The turns captured so far, or null when capture never started. */
  readTranscript: (callId: string) => CallTranscriptTurn[] | null;
  analyze: (
    callId: string,
    durationSeconds: number,
    purpose: string,
    userName: string
  ) => Promise<SuperhumanCallResult | null>;
  report: (callId: string, outcome: CallOutcome, request: OnBehalfCallRequest) => Promise<void>;
  /** Schedules the one next-day retry of a missed call (CALL_FOLLOWTHROUGH); null if none. */
  scheduleRetry?: (call: OnBehalfDispatch) => Promise<Date | null>;
  /** Puts the number on the do-not-call list when the person asks not to be called again. */
  recordOptOut?: (call: OnBehalfDispatch) => Promise<unknown>;
  /** True when the no-agent watchdog recorded the call as never placed (agent-join.ts neverPlaced). */
  neverPlaced?: (call: OnBehalfDispatch) => Promise<boolean>;
}

export const toOnBehalfCallRequest = onBehalfRequestFromDispatch;

/** The person asked not to be called again: never retried, and the number is put on the do-not-call list. */
const OPT_OUT_CUES =
  /\b((don'?t|do not|never) (ever )?call (me|us|here|this number)( again)?|(don'?t|do not|never) (ever )?call (again|back|anymore)|(stop|quit) calling|do not call|lose (this|my) number|(remove|take) (me|us|this number) off)\b/i;
/** Transcripts may carry typographic apostrophes ("don’t"); match them as straight ones. */
const straightApostrophes = (said: string): string =>
  said.replace(/[\u2018\u2019\u02bc`\u2032]/g, "'");
/** True when the words ask Ferni not to call again (OPT_OUT_CUES). Shared with family check-ins. */
export const isOptOutPhrase = (said: string): boolean =>
  OPT_OUT_CUES.test(straightApostrophes(said));
/** The person said no: never retried. */
const DECLINE_CUES = /\b(not interested|wrong number|no thank(s| you)|leave me alone)\b/i;
/** A real conversation has at least two replies from the person and lasts a little while. */
const MIN_REPLIES = 2;
const MIN_TALK_SECONDS = 20;

/**
 * How a call the person picked up went, from what they said. A voicemail
 * greeting is one or two "replies"; fewer than two replies, or a very short
 * call, means they hung up before Ferni really got to talk with them.
 */
export function classifyAnsweredCall(
  heard: string[],
  durationSeconds: number
): 'opted_out' | 'declined' | 'voicemail' | 'hung_up_early' | 'answered' {
  heard = heard.map(straightApostrophes);
  // A person saying no outranks anything that looks like a voicemail greeting.
  if (heard.some(isOptOutPhrase)) return 'opted_out';
  if (heard.some((h) => DECLINE_CUES.test(h))) return 'declined';
  if (heard.length <= 2 && heard.some(isRecordedGreeting)) return 'voicemail';
  if (heard.length < MIN_REPLIES || durationSeconds < MIN_TALK_SECONDS) return 'hung_up_early';
  return 'answered';
}

/**
 * Ferni's own fixed lines for what the person's words carried, never the words:
 * crisis language (it always reaches the requester, #2861) and money, an account
 * or a number. Empty when they carried neither.
 */
function flaggedLines(heard: string[], name: string): string {
  const risky = isRiskyCallerText(heard.join(' '));
  return [heardCrisis(heard) ? crisisCallerLine(name) : '', risky ? riskyCallerLine(name) : '']
    .filter(Boolean)
    .join(' ');
}

const withFlags = (said: string, flags: string): string => (flags ? `${said} ${flags}` : said);

/** The crisis guard's read of their words, joined and line by line. */
const heardCrisis = (heard: string[]): boolean =>
  crisisRead(heard.join(' ')) || heard.some(crisisRead);

/**
 * With follow-through on, how the call went by what they said: a voicemail greeting,
 * a no or an opt-out, a quick hang-up. Null when they talked.
 */
function heardOutcome(
  call: OnBehalfDispatch,
  heard: string[],
  durationSeconds: number,
  voicemailSpoken: boolean
): CallOutcome | null {
  const who = ownerContact(call.contact, call.requester.name); // CONTACT_NAME_AS_SAID: "your mom"
  const how = classifyAnsweredCall(heard, durationSeconds);
  if (how === 'voicemail') {
    return {
      callId: call.callId,
      status: 'voicemail',
      objectiveAchieved: false,
      outcome: `I got ${who.name}'s voicemail. Want me to try again later?`,
      ...retryOffer(),
      voicemailLeft: voicemailSpoken,
    };
  }
  if (how === 'opted_out' || how === 'declined') {
    return {
      callId: call.callId,
      status: 'completed',
      objectiveAchieved: false,
      // Crisis words still reach the requester when they opt out (#2861); on, they lead.
      outcome: declinedWords(who, how, flaggedLines(heard, call.contact.name), heardCrisis(heard)),
    };
  }
  if (how === 'hung_up_early') {
    return {
      callId: call.callId,
      status: 'completed',
      objectiveAchieved: false,
      outcome: withFlags(
        `I reached ${who.name}, but they had to go before we really got to talk.`,
        flaggedLines(heard, call.contact.name)
      ),
    };
  }
  return null;
}

/**
 * What the requester is told. `turns` is the raw transcript (null if capture
 * never started); `analysis` is the LLM's read of it (null if that failed).
 * The other person's own words are never kept: the stored result carries the
 * call's status and the model's summary only, and with no summary it says so
 * (summaryUnavailable). The model's read is untrusted and goes through
 * screenedCallerText before it reaches the requester's prompt, push, email or calendar.
 */
export function buildCallOutcome(
  call: OnBehalfDispatch,
  turns: CallTranscriptTurn[] | null,
  analysis: SuperhumanCallResult | null,
  disposition?: CallDisposition,
  durationSeconds = Infinity,
  voicemailSpoken = false
): CallOutcome {
  const name = call.contact.name;
  const said = ownerContact(call.contact, call.requester.name).name; // screens use `name`
  // What Ferni knew when it hung up beats what the transcript suggests: a
  // voicemail greeting is transcribed as the other side talking. But "left a
  // message" needs the voicemail path's own record that it spoke one, never the
  // model's say-so (prod 10-24: voicemail_left with no message spoken).
  if (disposition === 'voicemail_left') {
    return {
      callId: call.callId,
      status: 'voicemail',
      objectiveAchieved: false,
      outcome: voicemailWords(voicemailSpoken, said).outcome,
      ...retryOffer(!voicemailSpoken),
      voicemailLeft: voicemailSpoken,
    };
  }
  if (disposition === 'unreachable') {
    return {
      callId: call.callId,
      status: 'no_answer',
      objectiveAchieved: false,
      outcome: `I couldn't reach ${said}; their voicemail wasn't taking messages. Want me to try again later?`,
      ...retryOffer(),
    };
  }
  if (disposition === 'wrong_number') {
    return {
      callId: call.callId,
      status: 'failed',
      objectiveAchieved: false,
      outcome: `The number I have for ${said} reached someone else. Can you double-check it?`,
      callbackRequired: false,
    };
  }
  if (disposition === 'refused') {
    return {
      callId: call.callId,
      status: 'completed',
      objectiveAchieved: false,
      outcome: declinedWords({ ...call.contact, name: said }, 'refused'),
      ...retryOffer(!callbackMeansAskedOn()), // on: a no is handed back, never redialled
    };
  }
  if (turns === null) {
    return {
      callId: call.callId,
      status: 'failed',
      objectiveAchieved: false,
      outcome: `I called ${said}, but something went wrong on my end and I lost track of how it went. Want me to try again?`,
      ...retryOffer(),
    };
  }

  const heard = turns.filter((t) => t.role === 'recipient').map((t) => t.content);
  if (heard.length === 0) {
    return {
      callId: call.callId,
      status: 'no_answer',
      objectiveAchieved: false,
      outcome: `I called ${said} but couldn't reach them. Want me to try again later?`,
      ...retryOffer(),
    };
  }

  // On a personal call they said no to having it passed along: before every other branch,
  // so no path (a quick hang-up, a failed analysis) keeps what they said. A crisis still goes.
  if (passAlongDeclined(call.script, turns)) {
    const optedOut = isCallFollowthroughEnabled() && heard.some(isOptOutPhrase);
    return {
      callId: call.callId,
      status: 'completed',
      objectiveAchieved: false,
      outcome: withFlags(passAlongDeclinedLine(said, optedOut), flaggedLines(heard, name)),
    };
  }

  const heardAs = isCallFollowthroughEnabled()
    ? heardOutcome(call, heard, durationSeconds, voicemailSpoken)
    : null;
  if (heardAs) return heardAs;

  if (!analysis) {
    return {
      callId: call.callId,
      status: 'completed',
      objectiveAchieved: false,
      outcome: withFlags(
        `I talked with ${said}, but I couldn't put together a summary of the call.`,
        flaggedLines(heard, name)
      ),
      summaryUnavailable: true,
    };
  }

  const { insights, friendlyReport } = analysis;
  const clean = (items: string[] | undefined) =>
    (items ?? []).map((item) => screenedCallerText(item, name, 200)).filter(Boolean);
  const actionItems = [
    ...clean(insights.messagesForUser).map((m) => `${startingInOwnerWords(said)} said: ${m}`),
    ...clean(insights.actionItems),
  ];
  const outcome = screenedCallerText(friendlyReport || insights.summary, name, 500);
  // Screened again once joined: clean pieces can join into a link, a number or an instruction.
  const message = screenedCallerText(clean(insights.messagesForUser).join(' '), name, 200);
  // Crisis words the model left out still reach the requester, in Ferni's words (#2861):
  // in the outcome and in the message, the two the requester is told.
  const safety =
    heardCrisis(heard) && ![outcome, message].some(carriesCrisis) ? crisisCallerLine(name) : '';
  return {
    callId: call.callId,
    status: 'completed',
    objectiveAchieved: insights.objectiveAchieved,
    outcome: withFlags(outcome, safety),
    transcriptSummary: screenedCallerText(insights.detailedSummary || insights.summary, name, 600),
    callbackRequired: insights.callbackRequested,
    callbackTime: screenedCallerText(insights.callbackDetails, name, 100) || undefined,
    actionItems: actionItems.length > 0 ? actionItems : undefined,
    message: [safety, message].filter(Boolean).join(' ') || undefined,
  };
}

/** Start capturing the call's transcript. Call once the outbound context is set. */
export async function beginOnBehalfCall(sessionId: string, call: OnBehalfDispatch): Promise<void> {
  const { initializeTranscriptCapture } =
    await import('../../services/outreach/call-transcript-intelligence.js');
  const { initializeOnBehalfCapture } =
    await import('../integrations/on-behalf-transcript-capture.js');

  initializeTranscriptCapture(call.callId, call.contact.name, call.contact.relationship);
  // Only called for a verified dispatch: lets other paths in this job (voicemail
  // detection) schedule the retry by callId without rebuilding the dispatch.
  if (isCallFollowthroughEnabled()) {
    const { rememberVerifiedCall } = await import('../../services/outreach/call-retry.js');
    rememberVerifiedCall(call);
  }
  if (!initializeOnBehalfCapture(sessionId)) {
    log.warn({ sessionId, callId: call.callId }, 'No outbound context; turns will not be captured');
  }
}

async function defaultPorts(): Promise<CallLifecyclePorts> {
  const transcripts = await import('../../services/outreach/call-transcript-intelligence.js');
  const { captureCallResult } = await import('../../services/outreach/call-result-capture.js');
  const control = await import('./call-control.js');
  const { neverPlaced } = await import('../../services/outreach/agent-join.js');
  const { scheduleCallRetry, recordCallOptOut } =
    await import('../../services/outreach/call-retry.js');
  return {
    readDisposition: control.takeCallDisposition,
    readVoicemailSpoken: takeVoicemailSpoken,
    readTranscript: (callId) => transcripts.getActiveTranscript(callId)?.turns.slice() ?? null,
    analyze: transcripts.analyzeCompletedCall,
    report: captureCallResult,
    scheduleRetry: (call) => scheduleCallRetry(call),
    neverPlaced: (call) => neverPlaced(call.callId, call.requester.userId),
    recordOptOut: (call) =>
      recordCallOptOut(call.contact.phone, {
        callId: call.callId,
        requesterUserId: call.requester.userId,
      }),
  };
}

/** The report under way (or done) per callId, so every exit path waits for the one report. */
const reports = new Map<string, Promise<CallOutcome | null>>();

/** The fixed reason logged when a finished call's result is dropped for an unsigned dispatch. */
export const UNSIGNED_RESULT_DROPPED = 'unsigned_dispatch';

/**
 * Report the finished call to the requester. `trusted` says the dispatch was
 * signed by our server (verifyOnBehalfDispatch); a forged one never reports
 * and never touches state belonging to the callId it names.
 * Safe to call from every session exit path: only the first call for a callId
 * reports, and a later one waits for that report to finish (the job's
 * shutdown callback relies on this to keep the process alive until the
 * requester has been told). Never throws.
 */
export async function completeOnBehalfCall(
  sessionId: string,
  call: OnBehalfDispatch,
  durationSeconds: number,
  trusted: boolean,
  ports?: CallLifecyclePorts
): Promise<CallOutcome | null> {
  // An unsigned dispatch names a callId someone else chose: touch nothing keyed
  // by it (another call's report guard or transcript), only this session.
  if (!trusted) {
    // The result is dropped, not stored: the only place to keep it is under the
    // user the dispatch names, and an unsigned dispatch can name anyone.
    log.warn(
      { callId: call.callId, reason: UNSIGNED_RESULT_DROPPED },
      'On-behalf call result dropped: unsigned dispatch'
    );
    const { cleanupOnBehalfCapture } =
      await import('../integrations/on-behalf-transcript-capture.js');
    cleanupOnBehalfCapture(sessionId);
    return null;
  }
  const running = reports.get(call.callId);
  if (running) {
    await running;
    return null;
  }
  const reported = reportCall(sessionId, call, durationSeconds, ports);
  reports.set(call.callId, reported);
  return reported;
}

async function reportCall(
  sessionId: string,
  call: OnBehalfDispatch,
  durationSeconds: number,
  ports?: CallLifecyclePorts
): Promise<CallOutcome | null> {
  try {
    const p = ports ?? (await defaultPorts());
    const { readDisposition, readVoicemailSpoken, readTranscript, analyze, report } = p;
    const { scheduleRetry, recordOptOut } = p;
    const disposition = readDisposition(sessionId);
    const voicemailSpoken = readVoicemailSpoken?.(sessionId) === true;
    const turns = readTranscript(call.callId);
    const heard = turns?.filter((t) => t.role === 'recipient').map((t) => t.content) ?? [];
    if (heard.length === 0 && (await p.neverPlaced?.(call))) return null; // a late agent: nothing rang
    // Ferni's own read of how the call ended comes first; then, with follow-through,
    // what the person said (a voicemail greeting, a no, a quick hang-up).
    const talked =
      (disposition === undefined || disposition === 'completed') &&
      heard.length > 0 &&
      // A no to passing it along keeps their words from the summary model too.
      !passAlongDeclined(call.script, turns ?? []) &&
      (!isCallFollowthroughEnabled() ||
        classifyAnsweredCall(heard, durationSeconds) === 'answered');
    let analysis: SuperhumanCallResult | null = null;
    if (talked) {
      analysis = await analyze(
        call.callId,
        durationSeconds,
        call.purpose,
        call.requester.name
      ).catch((error: unknown) => {
        log.warn(
          { error: String(error), callId: call.callId },
          'Call analysis failed; reporting raw'
        );
        return null;
      });
    }

    const request = toOnBehalfCallRequest(call);
    // A missed call in Ferni's words (#4468) before "I'll try again tomorrow" can follow;
    // captureCallResult rewords it again, to the same words.
    let outcome = spokenOutcome(
      buildCallOutcome(call, turns, analysis, disposition, durationSeconds, voicemailSpoken),
      ownerContact(call.contact, call.requester.name).name // CONTACT_NAME_AS_SAID: "your mom"
    );
    const followthrough = isCallFollowthroughEnabled();
    const heardAs = followthrough ? classifyAnsweredCall(heard, durationSeconds) : 'answered';
    if (heardAs === 'opted_out') {
      // A failed write must not cost the requester their report; the retry is refused below anyway.
      await Promise.resolve(recordOptOut?.(call)).catch((error: unknown) =>
        log.error({ error: String(error), callId: call.callId }, 'Could not record call opt-out')
      );
    }
    // Only a call nobody answered, or that reached voicemail, is retried.
    // A voicemail is retried only when the words heard read as a recorded greeting
    // (or nothing was transcribed); anything a person might have said fails closed.
    const machine = heardAs === 'voicemail' || heard.length === 0;
    const missed = outcome.status === 'no_answer' || (outcome.status === 'voicemail' && machine);
    const refused = heardAs === 'opted_out' || heardAs === 'declined';
    if (followthrough && missed && !refused && scheduleRetry) {
      const retryAt = await scheduleRetry(call);
      if (retryAt) {
        // Keep whatever the report said about the call; the retry replaces only the offer.
        const said = outcome.outcome.replace(/\s*Want me to try again later\?\s*$/, '');
        outcome = {
          ...outcome,
          outcome: `${said} I'll try again tomorrow.`,
          ...retryOffer(false),
        };
      }
    }
    const refined =
      disposition === 'wrong_number'
        ? 'wrong-number'
        : disposition === 'refused' || refused
          ? 'declined'
          : undefined;
    if (refined) noteCallRefinement(call.callId, refined); // read by captureCallResult's PROMISE_OUTCOME
    await report(call.callId, outcome, request);
    log.info(
      { callId: call.callId, status: outcome.status, objectiveAchieved: outcome.objectiveAchieved },
      'On-behalf call reported to requester'
    );
    return outcome;
  } catch (error) {
    log.error({ error: String(error), callId: call.callId }, 'Failed to report on-behalf call');
    return null;
  } finally {
    const { cleanupOnBehalfCapture } =
      await import('../integrations/on-behalf-transcript-capture.js');
    const { forgetOnBehalfCallRoom } = await import('./call-control.js');
    forgetOnBehalfCallRoom(sessionId);
    const transcripts = await import('../../services/outreach/call-transcript-intelligence.js');
    cleanupOnBehalfCapture(sessionId);
    if (transcripts.hasActiveTranscript(call.callId))
      transcripts.finalizeTranscript(call.callId, durationSeconds);
  }
}
