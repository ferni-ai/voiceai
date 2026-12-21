/**
 * Conversational Voice Call Outreach
 *
 * > "We show up. Not because you asked. Because we noticed."
 *
 * Creates outbound voice calls where Ferni (or other personas) can:
 * - Deliver SSML-enhanced messages that sound human
 * - Have two-way conversations (not just voicemails)
 * - Handle user responses naturally
 *
 * Uses LiveKit + Twilio SIP integration for real voice calls.
 *
 * @module ConversationalCalls
 */

import { createLogger } from '../../utils/safe-logger.js';
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { emergencyDialRefusal } from '../safety/index.js';
import { ownerRefusal } from '../messaging/consent-reach.js';
import { heldSender } from './checkin-replies.js';
import { isCallHoursGuardOn } from './call-hours-guard.js';
import { calleeCallHold, callHoursRecipients, holdForCallees } from './call-hours-recipient.js';
import { placeLiveAgentCall, ringsWithLiveAgent } from './live-agent-call.js';
import { carryOwnCallMe, heldCall, isOwnCallMe, markedCrisisCallMe } from './held-call.js';
import { deferredCallRequest, pausedCall } from './outreach-pause.js';
import * as handoff from './pending-call-handoff.js';
import { toTwilioSsml } from './twilio-ssml.js';
import { twilioCallbackUrl } from './webhooks/twilio-callback-url.js';

const log = createLogger({ module: 'ConversationalCalls' });

// ============================================================================
// TYPES
// ============================================================================

export interface ProactiveCallRequest {
  userId: string;
  phoneNumber: string;
  message: string;
  ssml: string;
  personaId: string;
  reason: string;
  scheduledFor?: Date;

  // Call behavior
  maxDuration?: number; // seconds
  enableConversation?: boolean; // Allow two-way talk?
  voicemailFallback?: boolean; // Leave message if no answer?
  askedFor?: boolean; // they asked for or set it: a pause doesn't stop it (outreach-pause.ts)
  toContact?: boolean; // the callee is someone else the member calls: the callee's calling hours
  attempts?: number; // dials that already failed (pending-call-handoff.ts)
}

export interface CallResult {
  success: boolean;
  id?: string; // Alias for callId for backward compatibility
  callId?: string;
  twilioCallSid?: string; // Twilio call SID if available
  livekitRoomName?: string; // LiveKit room name for voice agent
  status?:
    | 'scheduled'
    | 'initiated'
    | 'initiating'
    | 'ringing'
    | 'answered'
    | 'voicemail'
    | 'no_answer'
    | 'failed';
  error?: string;
  live?: boolean; // the persona's live agent rang (live-agent-call.ts), not a Twilio <Say>
  context?: OutboundCallContext;
  initiatedAt?: string;
  answeredAt?: string;
  completedAt?: string;
  callDurationSeconds?: number;
  voicemailLeft?: boolean;
  conversationSummary?: string;
  followUpActions?: string[];
}

export interface ScheduledCall {
  id: string;
  userId: string;
  phoneNumber: string;
  message: string;
  ssml: string;
  personaId: string;
  reason: string;
  scheduledFor: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled' | 'deferred';
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  lastAttemptAt?: string;
  completedAt?: string;
  outcome?: string;
  retry?: handoff.RetryOptions; // PENDING_CALLS_VIA_DEFERRED
}

// ============================================================================
// SSML ENHANCEMENT
// ============================================================================

/**
 * Enhance SSML for Cartesia TTS to sound natural
 *
 * Adds:
 * - Natural breathing pauses
 * - Emotional emphasis
 * - Conversational rhythm
 */
export function enhanceSSMLForCall(ssml: string, personaId: string): string {
  if (handoff.handoffEnabled() && ssml.includes('<voice name="')) return ssml; // a retry's row
  let enhanced = ssml;

  // If not already wrapped in <speak>, wrap it
  if (!enhanced.startsWith('<speak>')) {
    enhanced = `<speak>${enhanced}</speak>`;
  }

  // Add Cartesia-specific voice settings based on persona
  const voiceSettings = getPersonaVoiceSettings(personaId);

  // Inject voice control at the start (after <speak>)
  const voiceControl = `<voice name="${voiceSettings.voiceId}"><prosody rate="${voiceSettings.rate}" pitch="${voiceSettings.pitch}">`;
  const voiceControlEnd = '</prosody></voice>';

  enhanced = enhanced.replace('<speak>', `<speak>${voiceControl}`);
  enhanced = enhanced.replace('</speak>', `${voiceControlEnd}</speak>`);

  // Add a greeting pause at the start (makes it feel less robotic)
  enhanced = enhanced.replace(voiceControl, `${voiceControl}<break time="400ms"/>`);

  // Add a closing pause (gives space before hanging up)
  enhanced = enhanced.replace(voiceControlEnd, `<break time="500ms"/>${voiceControlEnd}`);

  return enhanced;
}

interface VoiceSettings {
  voiceId: string;
  rate: string;
  pitch: string;
}

function getPersonaVoiceSettings(personaId: string): VoiceSettings {
  const settings: Record<string, VoiceSettings> = {
    ferni: { voiceId: 'nova', rate: '0.95', pitch: '+0%' },
    peter: { voiceId: 'alloy', rate: '1.0', pitch: '-2%' },
    maya: { voiceId: 'shimmer', rate: '0.98', pitch: '+3%' },
    alex: { voiceId: 'echo', rate: '1.02', pitch: '0%' },
    jordan: { voiceId: 'fable', rate: '0.97', pitch: '+2%' },
    nayan: { voiceId: 'onyx', rate: '0.9', pitch: '-3%' },
  };

  return settings[personaId] || settings['ferni'];
}

// --- CALL SCHEDULING ---

/** Schedule a proactive outreach call */
export async function scheduleProactiveCall(request: ProactiveCallRequest): Promise<CallResult> {
  const {
    userId,
    phoneNumber,
    message,
    ssml,
    personaId,
    reason,
    scheduledFor: requestedFor = new Date(),
    maxDuration = 120,
    enableConversation = false,
    voicemailFallback = true,
  } = request;

  const callId = `call-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const emergency = emergencyDialRefusal(phoneNumber); // 911/988/N11, any spelling: never dialled
    if (emergency) return { success: false, error: `Not calling: ${emergency}` };
    const normalizedPhone = normalizePhoneNumber(phoneNumber);
    if (!normalizedPhone) return { success: false, error: 'Invalid phone number format' };
    if (await heldCall(request)) return { success: false, error: 'Not calling: held' };
    if (await pausedCall(request)) return { success: false, error: 'Not calling: outreach paused' };
    // MESSAGING_PIPELINE: the member's own number or one they hold a call grant for, never past an
    // opt-out. A call-hours hold is re-checked when placed (deferred-calls.ts), never stale.
    const refused = await ownerRefusal(userId, normalizedPhone, 'call');
    if (refused) return { success: false, error: `Not calling: ${refused}` };

    // Outside callee hours (CALL_HOURS_GUARD=on) it waits; a crisis text's "call me" never does.
    const held = await callHoursRecipients(userId, normalizedPhone, request.toContact);
    const call = { kind: 'proactive' as const, request: deferredCallRequest(request) };
    const hoursApply = requestedFor <= new Date() && !markedCrisisCallMe(request);
    const deferral = hoursApply && (await holdForCallees(userId, call, held));
    if (deferral) return { success: true, callId: deferral.id, status: 'scheduled' };
    const now = new Date(); // guard off: calleeCallHold reads the clock; a quiet call is stored
    const own = isOwnCallMe(request); // their own "call me": NIGHT_WINDOW_ALL_PATHS adds none
    const hours = hoursApply && !isCallHoursGuardOn() ? await calleeCallHold(held, now, own) : null;
    if (hours?.refused) return { success: false, error: `Not calling: ${hours.refused}` };
    const quiet = !!hours?.quiet;
    if (quiet) log.info({ userId, callId }, 'Call delayed due to quiet hours');
    const scheduledFor = quiet && hours ? hours.until : requestedFor;
    const later = await handoff.deferLater(request, scheduledFor); // PENDING_CALLS_VIA_DEFERRED
    if (later) return later;
    const enhancedSSML = enhanceSSMLForCall(ssml, personaId);

    const scheduledCall: ScheduledCall = {
      id: callId,
      userId,
      phoneNumber: normalizedPhone,
      message,
      ssml: enhancedSSML,
      personaId,
      reason,
      scheduledFor: scheduledFor.toISOString(),
      status: 'pending',
      attempts: handoff.priorAttempts(request),
      maxAttempts: 3,
      createdAt: new Date().toISOString(),
      retry: handoff.retryOptions(request),
    };
    carryOwnCallMe(request, scheduledCall); // the dial re-check (initiateCall) knows it too
    await saveScheduledCall(scheduledCall);
    const options = { maxDuration, enableConversation, voicemailFallback };
    return await dialNowOrLater(scheduledCall, scheduledFor, quiet, options);
  } catch (error) {
    log.error({ error: String(error), userId }, 'Failed to schedule proactive call');
    return { success: false, error: String(error) };
  }
}

/** A saved call due now (and not held for quiet hours) is dialled now; otherwise it stays scheduled. */
async function dialNowOrLater(
  call: ScheduledCall,
  scheduledFor: Date,
  quiet: boolean,
  options: Parameters<typeof initiateCall>[1]
): Promise<CallResult> {
  if (!quiet && scheduledFor.getTime() <= Date.now()) return initiateCall(call, options);
  log.info(
    { userId: call.userId, callId: call.id, scheduledFor: scheduledFor.toISOString() },
    'Proactive call scheduled'
  );
  return { success: true, callId: call.id, status: 'scheduled' };
}

/** Initiate an outbound call using Twilio + LiveKit */
async function initiateCall(
  call: ScheduledCall,
  options: {
    maxDuration: number;
    enableConversation: boolean;
    voicemailFallback: boolean;
  }
): Promise<CallResult> {
  try {
    if (await heldCall(call)) {
      await updateCallStatus(call.id, 'cancelled'); // MINOR_CARE_SHARED_HOLD, re-checked at the dial
      return { success: false, error: 'Not calling: held' };
    }
    await updateCallStatus(call.id, 'in_progress', { lastAttemptAt: new Date().toISOString() });
    if (await ringsWithLiveAgent(call)) return placeLiveAgentCall(call, updateCallStatus);
    const twilioSid = process.env.TWILIO_ACCOUNT_SID;
    const twilioToken = process.env.TWILIO_AUTH_TOKEN;
    const twilioPhone = process.env.TWILIO_PHONE_NUMBER;
    if (!twilioSid || !twilioToken || !twilioPhone) {
      log.warn({ callId: call.id }, 'Twilio not configured - call simulated');
      // In development, simulate the call
      if (process.env.NODE_ENV === 'development') {
        await updateCallStatus(call.id, 'completed', {
          completedAt: new Date().toISOString(),
          outcome: 'simulated_dev',
        });
        return { success: true, callId: call.id, status: 'answered' };
      }

      return { success: false, callId: call.id, error: 'Twilio not configured' };
    }

    const twiml = buildCallTwiML(call, options);
    const { createGatedTwilioSdkCall } = await import('../gated-outbound.js');
    const gatedCall = await createGatedTwilioSdkCall({
      userId: call.userId,
      credentials: { accountSid: twilioSid, authToken: twilioToken, phoneNumber: twilioPhone },
      callOptions: {
        to: call.phoneNumber,
        from: twilioPhone,
        twiml,
        machineDetection: options.voicemailFallback ? 'DetectMessageEnd' : 'Enable',
        machineDetectionTimeout: 3,
        timeout: 30,
        statusCallback: twilioCallbackUrl(
          '/api/outreach/webhooks/twilio/conversational-call-status'
        ),
        statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
      },
    });
    if (!gatedCall.ok) {
      return { success: false, callId: call.id, error: gatedCall.error ?? 'Blocked by ActionGate' };
    }
    await updateCallStatus(call.id, 'in_progress', { twilioSid: gatedCall.sid });
    log.info(
      { userId: call.userId, callId: call.id, twilioSid: gatedCall.sid },
      'Outbound call initiated'
    );

    return { success: true, callId: call.id, status: 'initiated' };
  } catch (error) {
    log.error({ error: String(error), callId: call.id }, 'Failed to initiate call');
    await handoff.settleThrownDial(call, updateCallStatus);
    return { success: false, callId: call.id, error: String(error) };
  }
}

/**
 * Build TwiML for the outbound call
 */
function buildCallTwiML(
  call: ScheduledCall,
  options: { enableConversation: boolean; voicemailFallback: boolean }
): string {
  // Use Cartesia for natural TTS
  // Note: In production, this would integrate with LiveKit for the actual voice synthesis
  // For now, we use Twilio's <Say> with SSML

  let twiml = '<?xml version="1.0" encoding="UTF-8"?><Response>';

  // Greeting with natural pause
  twiml += '<Pause length="1"/>';

  // Speak the message
  // Convert our SSML to Twilio's SSML format
  const twilioSsml = convertToTwilioSSML(call.ssml);
  twiml += `<Say voice="Polly.Joanna">${twilioSsml}</Say>`;

  if (options.enableConversation) {
    // Allow user to respond
    twiml += '<Gather input="speech" timeout="5" action="/api/outreach/call-response">';
    twiml += '<Say voice="Polly.Joanna">Is there anything you would like to share?</Say>';
    twiml += '</Gather>';
  }

  // Closing
  twiml += '<Pause length="1"/>';
  twiml += '<Say voice="Polly.Joanna">Take care. Talk soon.</Say>';
  twiml += '</Response>';

  return twiml;
}

/**
 * Convert our SSML to Twilio-compatible format
 */
function convertToTwilioSSML(ssml: string): string {
  // Escapes all text and keeps only checked speech tags (no TwiML injection).
  return toTwilioSsml(ssml);
}

// ============================================================================
// FIRESTORE OPERATIONS
// ============================================================================

async function saveScheduledCall(call: ScheduledCall): Promise<void> {
  try {
    const { getFirestoreDb } = await import('../superhuman/firestore-utils.js');
    const db = getFirestoreDb();
    if (!db) return;

    await db
      .collection('bogle_users')
      .doc(call.userId)
      .collection('scheduled_calls')
      .doc(call.id)
      .set(cleanForFirestore(call));
  } catch (error) {
    log.error({ error: String(error), callId: call.id }, 'Failed to save scheduled call');
  }
}

async function updateCallStatus(
  callId: string,
  status: ScheduledCall['status'],
  updates?: Record<string, unknown>
): Promise<void> {
  try {
    const { getFirestoreDb } = await import('../superhuman/firestore-utils.js');
    const db = getFirestoreDb();
    if (!db) return;

    // Find the call document (we don't have userId here, so query)
    const snapshot = await db
      .collectionGroup('scheduled_calls')
      .where('id', '==', callId)
      .limit(1)
      .get();

    if (!snapshot.empty) {
      await snapshot.docs[0].ref.update(
        cleanForFirestore({
          status,
          ...updates,
          updatedAt: new Date().toISOString(),
        })
      );
    }
  } catch (error) {
    log.warn({ error: String(error), callId }, 'Failed to update call status');
  }
}

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

function normalizePhoneNumber(phone: string): string | null {
  // Remove all non-digit characters
  const digits = phone.replace(/\D/g, '');

  // Validate length (US numbers: 10 or 11 with country code)
  if (digits.length === 10) {
    return `+1${digits}`;
  } else if (digits.length === 11 && digits.startsWith('1')) {
    return `+${digits}`;
  } else if (digits.length > 10) {
    // International number
    return `+${digits}`;
  }

  return null;
}

// ============================================================================
// CALL STATUS WEBHOOK HANDLER
// ============================================================================

export interface CallStatusUpdate {
  CallSid: string;
  CallStatus: handoff.TwilioCallStatus;
  CallDuration?: string;
  AnsweredBy?: 'human' | 'machine_start' | 'machine_end_beep' | 'fax' | 'unknown';
}

/**
 * Handle Twilio status callback
 */
export async function handleCallStatusUpdate(update: CallStatusUpdate): Promise<void> {
  const { CallSid, CallStatus, CallDuration, AnsweredBy } = update;

  log.info(
    { twilioSid: CallSid, status: CallStatus, answeredBy: AnsweredBy },
    'Call status update'
  );

  try {
    const { getFirestoreDb } = await import('../superhuman/firestore-utils.js');
    const db = getFirestoreDb();
    if (!db) return;

    // Find the call by Twilio SID
    const snapshot = await db
      .collectionGroup('scheduled_calls')
      .where('twilioSid', '==', CallSid)
      .limit(1)
      .get();

    if (snapshot.empty) {
      log.warn({ twilioSid: CallSid }, 'Call not found for status update');
      return;
    }

    const callDoc = snapshot.docs[0];
    const call = callDoc.data() as ScheduledCall;

    // Map Twilio status to our status
    let newStatus: ScheduledCall['status'] = call.status;
    let outcome: string | undefined;

    switch (CallStatus) {
      case 'completed':
        newStatus = 'completed';
        outcome = AnsweredBy === 'human' ? 'answered' : `voicemail_${AnsweredBy}`;
        break;
      case 'canceled':
      case 'busy':
      case 'no-answer':
      case 'failed':
        if (CallStatus === 'canceled' && !handoff.handoffEnabled()) break; // off: left as it was
        newStatus = handoff.missedCallStatus(call);
        outcome = CallStatus;
        break;
    }

    await callDoc.ref.update(
      cleanForFirestore({
        status: newStatus,
        outcome,
        duration: CallDuration ? parseInt(CallDuration, 10) : undefined,
        answeredBy: AnsweredBy,
        completedAt: CallStatus === 'completed' ? new Date().toISOString() : undefined,
        updatedAt: new Date().toISOString(),
      })
    );

    log.info({ callId: call.id, newStatus, outcome }, 'Call status updated');
  } catch (error) {
    log.error({ error: String(error), twilioSid: CallSid }, 'Failed to handle call status update');
  }
}

// ============================================================================
// BACKWARD COMPATIBILITY EXPORTS
// (Legacy API surface for existing code)
// ============================================================================

export type CallStatus =
  'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled' | 'deferred';
export type { ScheduledCall as OutboundCall };

export interface OutboundCallContext {
  // Simple mode (backward compatible)
  userId?: string;
  askedFor?: boolean; // they asked for or scheduled it (ProactiveCallRequest.askedFor)
  toContact?: boolean; // the callee is someone else the member calls (ProactiveCallRequest.toContact)
  phoneNumber?: string;
  message?: string;
  ssml?: string;
  personaId?: string;
  reason?: string;
  maxDuration?: number;

  // Rich context mode (proactive calls)
  trigger?: {
    id: string;
    type: string;
    reason: string;
    urgency?: 'low' | 'medium' | 'high' | 'critical';
  };
  user?: {
    id: string;
    name?: string;
    preferredName?: string;
    phone: string;
    relationshipStage?: 'new' | 'building' | 'established' | 'deep';
    timezone?: string;
  };
  context?: {
    lastConversationSummary?: string;
    activeCommitments?: string[];
    recentWins?: string[];
    avoidTopics?: string[];
    emotionalState?: string;
    insideJokes?: string[];
  };
  approach?: {
    tone?: string;
    primaryGoal?: string;
    maxDuration?: number;
    secondaryGoals?: string[];
  };
  persona?: string;
}

export interface ConversationalCallService {
  isConfigured: () => boolean;
  makeCall: (context: OutboundCallContext) => Promise<CallResult>;
  scheduleCall: (request: ProactiveCallRequest) => Promise<CallResult>;
  // Extended methods for outbound call management
  getActiveCall?: (callId: string) => Promise<CallResult | null>;
  getActiveCalls?: () => Promise<CallResult[]>;
  endCall?: (callId: string, reason?: string) => Promise<void>;
  updateCallSummary?: (callId: string, summary: CallSummaryUpdate) => Promise<void>;
  handleStatusCallback?: (
    callId: string,
    status: string,
    data?: StatusCallbackData
  ) => Promise<void>;
  handleMachineDetection?: (callId: string, answeredBy?: string) => Promise<string | void>;
}

export interface StatusCallbackData {
  callSid?: string;
  duration?: number;
  answeredBy?: string;
}

export interface CallSummaryUpdate {
  conversationSummary?: string;
  followUpActions?: string[];
  userMood?: string;
  keyTopics?: string[];
  receptivity?: string;
}

let serviceInstance: ConversationalCallService | null = null;

/**
 * Get the conversational call service instance
 * @deprecated Use scheduleProactiveCall directly
 */
// In-memory store for active calls (for development/testing)
const activeCalls = new Map<string, CallResult>();

export function getConversationalCallService(): ConversationalCallService {
  if (!serviceInstance) {
    serviceInstance = {
      isConfigured: isConversationalCallsConfigured,
      makeCall: async (ctx: OutboundCallContext): Promise<CallResult> => {
        const userId = ctx.userId || ctx.user?.id || '';
        const phoneNumber = ctx.phoneNumber || ctx.user?.phone || '';
        const message = ctx.message || ctx.approach?.primaryGoal || '';

        if (!userId || !phoneNumber || !message) {
          return {
            success: false,
            error: 'Missing required fields: userId, phoneNumber, or message',
          };
        }
        if (await heldSender(userId, phoneNumber))
          return { success: false, error: 'Not calling: held' }; // MINOR_CARE_SHARED_HOLD

        return scheduleProactiveCall({
          userId,
          phoneNumber,
          message,
          ssml: ctx.ssml || `<speak>${message}</speak>`,
          personaId: ctx.personaId || ctx.persona || 'ferni',
          reason: ctx.reason || ctx.trigger?.reason || 'outbound_call',
          maxDuration: ctx.maxDuration || ctx.approach?.maxDuration,
        });
      },
      scheduleCall: scheduleProactiveCall,

      // Extended methods
      getActiveCall: async (callId: string): Promise<CallResult | null> => {
        return activeCalls.get(callId) ?? null;
      },

      getActiveCalls: async (): Promise<CallResult[]> => {
        return Array.from(activeCalls.values());
      },

      endCall: async (callId: string, _reason?: string): Promise<void> => {
        const call = activeCalls.get(callId);
        if (call) {
          call.status = 'failed';
          call.completedAt = new Date().toISOString();
          activeCalls.delete(callId);
        }
      },

      updateCallSummary: async (callId: string, summary: CallSummaryUpdate): Promise<void> => {
        const call = activeCalls.get(callId);
        if (call) {
          call.conversationSummary = summary.conversationSummary;
          call.followUpActions = summary.followUpActions;
        }
      },

      handleStatusCallback: async (
        callId: string,
        status: string,
        _data?: StatusCallbackData
      ): Promise<void> => {
        const call = activeCalls.get(callId);
        if (call) {
          call.status = status as CallResult['status'];
          if (status === 'answered') {
            call.answeredAt = new Date().toISOString();
          } else if (status === 'failed' || status === 'no_answer') {
            call.completedAt = new Date().toISOString();
          }
        }
      },

      handleMachineDetection: async (
        _callId: string,
        answeredBy?: string
      ): Promise<string | void> => {
        if (answeredBy && answeredBy !== 'human') {
          // Return TwiML for voicemail
          return `<Response><Say>Hi, this is Ferni leaving a quick message. Talk to you soon!</Say></Response>`;
        }
        return undefined;
      },
    };
  }
  return serviceInstance;
}

/** Check if conversational calls are configured */
export function isConversationalCallsConfigured(): boolean {
  return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
}

/** Make a conversational call (legacy API). @deprecated Use scheduleProactiveCall directly */
export async function makeConversationalCall(context: OutboundCallContext): Promise<CallResult> {
  const userId = context.userId ?? context.user?.id ?? ''; // '' is no owner, never the callee
  const phoneNumber = context.phoneNumber || context.user?.phone || '';
  const message = context.message || context.approach?.primaryGoal || '';

  if (!userId || !phoneNumber || !message) {
    return { success: false, error: 'Missing required fields: userId, phoneNumber, or message' };
  }
  if (await heldSender(userId, phoneNumber)) return { success: false, error: 'Not calling: held' };

  return scheduleProactiveCall({
    userId,
    phoneNumber,
    message,
    ssml: context.ssml || `<speak>${message}</speak>`,
    personaId: context.personaId || context.persona || 'ferni',
    reason: context.reason || context.trigger?.reason || 'outbound_call',
    maxDuration: context.maxDuration || context.approach?.maxDuration,
    askedFor: context.askedFor,
    toContact: context.toContact,
  });
}

/** Format referral conversations for context injection. @deprecated Use the context builder */
export function formatReferralConversationsForContext(_userId?: string): string {
  // Stub for backward compatibility
  return '';
}
