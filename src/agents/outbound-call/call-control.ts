/**
 * Call control for on-behalf phone calls: lets Ferni end the call itself.
 *
 * On a phone call there is no app to close, so before this the call only
 * ended when the other person hung up (or a timeout fired). A person on the
 * phone says goodbye and hangs up; after leaving a voicemail they hang up.
 * The `endCall` tool does the same: it records how the call ended, lets
 * Ferni's last words finish playing, then deletes the call's LiveKit room,
 * which drops the phone leg and ends the session (the lifecycle then reports
 * the call, using the recorded disposition).
 *
 * The tool exists only in on-behalf call sessions.
 *
 * @module agents/outbound-call/call-control
 */

import { llm } from '@livekit/agents';
import { z } from 'zod';
import { createLogger } from '../../utils/safe-logger.js';
import { isCallOpeningAmdEnabled } from '../../config/call-opening-flag.js';
import {
  createLiveKitSipConferencePort,
  isThreeWayWarmPatchEnabled,
  WarmConferenceCallManager,
} from '../../services/outreach/conference-call-manager.js';
import { forgetVoicemailSpoken } from '../../services/outreach/voicemail-outcome.js';
import { deleteRoom } from '../shared/phone-goodbye.js';
import { DtmfIvrNavigator, isTelephonyV2IvrHoldEnabled } from './dtmf-ivr-navigator.js';
import { HoldMusicDetector } from './hold-music-detector.js';
import {
  auditCalleeSessionCapabilities,
  detectCalleePromptInjection,
  evaluateNegotiationProposal,
  guardCalleeToolInvocation,
  stripCalleeCapabilities,
} from './mandate-contract.js';

const log = createLogger({ module: 'outbound-call-control' });

export const END_CALL = 'endCall';

export const CALL_DISPOSITIONS = [
  'completed',
  'voicemail_left',
  'refused',
  'wrong_number',
] as const;
/** How a call ended: what Ferni can say with endCall, or that nobody real picked up. */
export type CallDisposition = (typeof CALL_DISPOSITIONS)[number] | 'unreachable';

interface CallSession {
  callId: string;
  roomName: string;
}

// Both keyed by the agent session, never by the dispatch's callId: a session
// can only record or read how its own call ended.
const sessions = new Map<string, CallSession>();
const dispositions = new Map<string, CallDisposition>();
const hungUp = new Set<string>();

/** Remember which room an on-behalf call session is in, so it can hang up. */
export function registerOnBehalfCallRoom(
  sessionId: string,
  callId: string,
  roomName: string
): void {
  sessions.set(sessionId, { callId, roomName });
}

/** The room of this session's on-behalf call, or undefined for any other session. */
export function onBehalfCallRoom(sessionId: string): string | undefined {
  return sessions.get(sessionId)?.roomName;
}

/** How Ferni said this session's call ended, if it hung up itself. Read once. */
export function takeCallDisposition(sessionId: string): CallDisposition | undefined {
  const disposition = dispositions.get(sessionId);
  dispositions.delete(sessionId);
  return disposition;
}

export function forgetOnBehalfCallRoom(sessionId: string): void {
  sessions.delete(sessionId);
  dispositions.delete(sessionId); // in case it was never read
  hungUp.delete(sessionId);
  forgetVoicemailSpoken(sessionId);
}

/** The call this session is placing on someone's behalf, if any. */
export function onBehalfCallFor(
  sessionId: string
): { callId: string; roomName: string } | undefined {
  return sessions.get(sessionId);
}

/**
 * True when this session's on-behalf call opens through answering-machine
 * detection (CALL_OPENING_AMD on). Such a session is never health-pinged: a
 * ping could make it speak while the phone rings.
 */
export function amdOpensCall(sessionId: string): boolean {
  return isCallOpeningAmdEnabled() && sessions.has(sessionId);
}

export type HangUp = (roomName: string) => Promise<void>;

/**
 * End this session's call, recording how it ended (if Ferni knows). Returns
 * false if the line couldn't be dropped.
 */
export async function hangUpCall(
  sessionId: string,
  disposition?: CallDisposition,
  hangUp: HangUp = deleteRoom
): Promise<boolean> {
  const call = sessions.get(sessionId);
  if (!call) return false;
  if (disposition && !dispositions.has(sessionId)) dispositions.set(sessionId, disposition);
  if (hungUp.has(sessionId)) return true; // the tool and the opening can both end the call
  try {
    await hangUp(call.roomName);
    hungUp.add(sessionId);
    log.info({ callId: call.callId, disposition }, 'Ferni hung up the call');
    return true;
  } catch (error) {
    log.error({ error: String(error), callId: call.callId }, 'Failed to hang up');
    return false;
  }
}

/**
 * The endCall tool for an on-behalf call session, or null for any other session.
 */
export function createEndCallTool(sessionId: string, hangUp: HangUp = deleteRoom) {
  if (!sessions.has(sessionId)) return null;

  return llm.tool({
    description:
      'Hang up this phone call. Call it right after your goodbye, once you have left a voicemail, ' +
      "if they won't talk with an AI, or if you reached the wrong person. Your last words finish " +
      'playing before the line drops.',
    parameters: z.object({
      outcome: z
        .enum(CALL_DISPOSITIONS)
        .describe(
          'completed: you talked and said goodbye; voicemail_left: you spoke a message after ' +
            'the greeting (the report checks); ' +
            "refused: they didn't want to talk; wrong_number: it wasn't the right person"
        ),
    }),
    execute: async ({ outcome }, { ctx }) => {
      dispositions.set(sessionId, outcome);
      try {
        await ctx.waitForPlayout();
      } catch {
        // Hang up anyway; a cut-off goodbye beats a line left open
      }
      return (await hangUpCall(sessionId, outcome, hangUp))
        ? 'The call has ended.'
        : "The line didn't drop. Stay quiet; the call will end when they hang up.";
    },
  });
}

/**
 * Strips all owner-scoped tools from an outbound callee session when
 * TELEPHONY_V2_IVR_HOLD is enabled. Byte-identical passthrough when off.
 */
export function sanitizeOutboundCallTools<T>(
  sessionId: string,
  tools: Readonly<Record<string, T>>
): Record<string, T> {
  const call = sessions.get(sessionId);
  if (!call || !isTelephonyV2IvrHoldEnabled()) return { ...tools };
  const stripped = stripCalleeCapabilities(tools, {
    callId: call.callId,
    isCalleeSession: true,
  });
  auditCalleeSessionCapabilities(Object.keys(stripped.safeTools), call.callId);
  return stripped.safeTools;
}

/**
 * Creates a session-scoped Telephony v2 controller (IVR navigator, hold-music
 * detector, mandate evaluator, callee guard, and optional 3-way warm patch-in
 * manager) when either Telephony v2 flag is enabled. Returns null when off.
 */
export function createOutboundCallTelephonyV2(sessionId: string) {
  const call = sessions.get(sessionId);
  if (!call) return null;
  const ivrHoldOn = isTelephonyV2IvrHoldEnabled();
  const warmPatchOn = isThreeWayWarmPatchEnabled();
  if (!ivrHoldOn && !warmPatchOn) return null;

  const ivrNavigator = new DtmfIvrNavigator({ callId: call.callId });
  const holdDetector = new HoldMusicDetector({ callId: call.callId });
  const conferenceManager = warmPatchOn
    ? new WarmConferenceCallManager({
        sipPort: createLiveKitSipConferencePort({
          livekitUrl: process.env.LIVEKIT_URL ?? '',
          livekitApiKey: process.env.LIVEKIT_API_KEY ?? '',
          livekitApiSecret: process.env.LIVEKIT_API_SECRET ?? '',
        }),
      })
    : null;

  return {
    callId: call.callId,
    roomName: call.roomName,
    ivrNavigator,
    holdDetector,
    conferenceManager,
    evaluateProposal: evaluateNegotiationProposal,
    detectInjection: (utterance: string) => detectCalleePromptInjection(utterance, call.callId),
    guardTool: (toolName: string, utterance?: string) =>
      guardCalleeToolInvocation(toolName, call.callId, utterance),
  };
}
