/**
 * Conversational Call Service - Two-Way AI Voice Calls
 *
 * Enables full two-way voice conversations where:
 * 1. Twilio makes the outbound call
 * 2. Audio streams via WebSocket to our bridge
 * 3. Bridge connects to LiveKit room with AI agent
 * 4. Agent responds in real-time using Cartesia TTS
 *
 * This is for INTERACTIVE calls where the recipient speaks back.
 * For one-way messages, use natural-call.service.ts instead.
 *
 * @module conversational-call.service
 */

import { EventEmitter } from 'events';
import { ownerRefusal } from '../messaging/consent-reach.js';
import { getPersonaDisplayName } from '../../personas/voice-registry.js';
import { createLogger } from '../../utils/safe-logger.js';
import { emergencyDialRefusal } from '../../utils/dialable-number.js';
import { generateStreamTwiml, getTwilioStreamBridge } from './twilio-stream-bridge.js';

const log = createLogger({ module: 'conversational-call' });

// Environment
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID || '';
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN || '';
const TWILIO_PHONE_NUMBER = process.env.TWILIO_PHONE_NUMBER || '';
const STREAM_WEBHOOK_URL = process.env.TWILIO_STREAM_WEBHOOK_URL || '';
const LIVEKIT_URL = process.env.LIVEKIT_URL || '';
const LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY || '';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || '';

// ============================================================================
// TYPES
// ============================================================================

export interface ConversationalCallRequest {
  /** Phone number to call */
  phone: string;
  /** Recipient's name */
  recipientName: string;
  /** User ID (for context and memory access) */
  userId: string;
  /** Persona making the call (default: ferni) */
  personaId?: string;
  /** Purpose of the call (used for agent context) */
  purpose: string;
  /** Specific objective (what should the agent accomplish?) */
  objective?: string;
  /** Initial greeting (spoken before connecting to agent) */
  greeting?: string;
  /** Call type for routing and behavior */
  callType?:
    'appointment_scheduling' | 'business_inquiry' | 'personal_call' | 'follow_up' | 'general';
  /** Additional context for the agent */
  context?: Record<string, unknown>;
  /** Timeout in seconds (default: 300 = 5 minutes) */
  timeoutSeconds?: number;
}

export interface ConversationalCallResult {
  success: boolean;
  message: string;
  callSid?: string;
  roomName?: string;
  error?: string;
}

export interface CallSession {
  callId: string;
  callSid: string;
  roomName: string;
  phone: string;
  recipientName: string;
  userId: string;
  personaId: string;
  purpose: string;
  objective?: string;
  callType: string;
  status: 'initiating' | 'ringing' | 'connected' | 'ended' | 'failed';
  startedAt: Date;
  connectedAt?: Date;
  endedAt?: Date;
  duration?: number;
  outcome?: {
    success: boolean;
    summary?: string;
    extractedData?: Record<string, unknown>;
  };
}

// ============================================================================
// CALL TRACKING
// ============================================================================

const activeCalls = new Map<string, CallSession>();
const callEmitter = new EventEmitter();

/**
 * Get an active call session
 */
export function getCallSession(callId: string): CallSession | undefined {
  return activeCalls.get(callId);
}

/**
 * Get all active calls
 */
export function getActiveCalls(): CallSession[] {
  return Array.from(activeCalls.values()).filter(
    (c) => c.status !== 'ended' && c.status !== 'failed'
  );
}

/**
 * Subscribe to call events
 */
export function onCallEvent(
  event: 'connected' | 'ended' | 'outcome',
  callback: (session: CallSession) => void
): void {
  callEmitter.on(event, callback);
}

// ============================================================================
// CONFIGURATION CHECK
// ============================================================================

/**
 * Check if conversational calling is properly configured
 */
export function isConversationalCallingConfigured(): {
  configured: boolean;
  missing: string[];
} {
  const missing: string[] = [];

  if (!TWILIO_ACCOUNT_SID) missing.push('TWILIO_ACCOUNT_SID');
  if (!TWILIO_AUTH_TOKEN) missing.push('TWILIO_AUTH_TOKEN');
  if (!TWILIO_PHONE_NUMBER) missing.push('TWILIO_PHONE_NUMBER');
  if (!STREAM_WEBHOOK_URL) missing.push('TWILIO_STREAM_WEBHOOK_URL');
  if (!LIVEKIT_URL) missing.push('LIVEKIT_URL');
  if (!LIVEKIT_API_KEY) missing.push('LIVEKIT_API_KEY');
  if (!LIVEKIT_API_SECRET) missing.push('LIVEKIT_API_SECRET');

  return {
    configured: missing.length === 0,
    missing,
  };
}

// ============================================================================
// MAIN SERVICE
// ============================================================================

/**
 * Make a two-way conversational call
 *
 * The call flow:
 * 1. Create LiveKit room with agent context
 * 2. Initiate Twilio call with Stream TwiML
 * 3. Twilio streams audio to our WebSocket bridge
 * 4. Bridge connects audio to LiveKit room
 * 5. AI agent handles the conversation
 * 6. Results are captured and returned
 */
export async function makeConversationalCall(
  request: ConversationalCallRequest
): Promise<ConversationalCallResult> {
  const config = isConversationalCallingConfigured();
  if (!config.configured) {
    return {
      success: false,
      message: `Conversational calling not configured. Missing: ${config.missing.join(', ')}`,
      error: 'CONFIGURATION_ERROR',
    };
  }

  // 911/988/N11 in any spelling: never dialled, the owner's own number included (dialable-number.ts)
  const emergency = emergencyDialRefusal(request.phone);
  if (emergency)
    return { success: false, message: `Not calling: ${emergency}`, error: 'EMERGENCY_NUMBER' };
  // MESSAGING_PIPELINE: the owner's own number, or someone who gave this owner a call grant.
  const refused = await ownerRefusal(request.userId, request.phone, 'call');
  if (refused) return { success: false, message: `Not calling: ${refused}`, error: 'OPTED_OUT' };
  // MINOR_CARE_SHARED_HOLD: checks the number it dials (step 4), not the raw string
  const { heldSender, toE164 } = await import('../outreach/checkin-replies.js');
  const e164Phone = toE164(request.phone); // a foreign number is never re-read as +1
  if (!e164Phone)
    return { success: false, message: 'Not calling: not a phone number', error: 'INVALID_NUMBER' };
  if (await heldSender(request.userId, e164Phone))
    return { success: false, message: 'Not calling: held', error: 'HELD' };
  const { ownerCallQuiet } = await import('../outreach/owner-call-quiet.js'); // CRISIS_QUIET_HOLDS_OWNER_CALLS
  const quiet = await ownerCallQuiet({ userId: request.userId, toPhone: e164Phone });
  if (quiet) return { success: false, message: quiet, error: 'QUIET' };

  const personaId = request.personaId || 'ferni';
  const personaName = getPersonaDisplayName(personaId);
  const callId = generateCallId();
  const roomName = `call_${callId}`;

  log.info(
    {
      callId,
      phone: maskPhone(request.phone),
      personaId,
      purpose: request.purpose,
      callType: request.callType || 'general',
    },
    `📞 Initiating conversational call as ${personaName}`
  );

  try {
    // 1. Initialize the stream bridge if not already running
    const bridge = getTwilioStreamBridge({
      livekitUrl: LIVEKIT_URL,
      livekitApiKey: LIVEKIT_API_KEY,
      livekitApiSecret: LIVEKIT_API_SECRET,
    });

    // 2. Create LiveKit room with agent context (agent will be dispatched separately)
    const { RoomServiceClient } = await import('livekit-server-sdk');
    const roomService = new RoomServiceClient(LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET);

    const roomMetadata = JSON.stringify({
      type: 'conversational_call',
      callId,
      userId: request.userId,
      personaId,
      recipientName: request.recipientName,
      purpose: request.purpose,
      objective: request.objective,
      callType: request.callType || 'general',
      context: request.context,
    });

    await roomService.createRoom({
      name: roomName,
      emptyTimeout: request.timeoutSeconds || 300,
      maxParticipants: 10,
      metadata: roomMetadata,
    });

    log.debug({ roomName, metadataLength: roomMetadata.length }, 'Created LiveKit room');

    // 3. Generate TwiML to start the stream
    // IMPORTANT: NO greeting in TwiML! The agent will speak through the stream.
    // This ensures proper two-way audio (track="both_tracks").
    const twiml = generateStreamTwiml({
      websocketUrl: STREAM_WEBHOOK_URL,
      roomName,
      customParameters: {
        callId,
        userId: request.userId,
        userName: (request.context?.userName as string) || 'User',
        recipientName: request.recipientName,
        purpose: request.purpose,
        objective: request.objective || 'Have a conversation',
        callType: request.callType || 'general',
        personaId,
      },
    });

    // 4. Initiate the Twilio call via ActionGate (to e164Phone, the number the hold checked)
    const { initiateGatedTwilioCall } = await import('../outreach/delivery/index.js');
    const callRes = await initiateGatedTwilioCall(
      {
        to: e164Phone,
        twiml,
        timeoutMs: 15000,
        credentials: {
          accountSid: TWILIO_ACCOUNT_SID,
          authToken: TWILIO_AUTH_TOKEN,
          phoneNumber: TWILIO_PHONE_NUMBER,
        },
        userId: request.userId,
        extraParams: {
          MachineDetection: 'Enable', // Detect answering machines
          MachineDetectionTimeout: '5',
          StatusCallback: `${STREAM_WEBHOOK_URL.replace('/stream', '/status')}`,
          StatusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'].join(' '),
        },
      },
      { toolId: 'callAndConverse' }
    );

    if (!callRes.ok) {
      const error = callRes.error || 'Call initiation failed';
      log.error({ error, callId }, 'Failed to initiate Twilio call');
      return {
        success: false,
        message: callRes.blocked ? error : `Call failed: ${error}`,
        error: callRes.blocked ? 'ACTION_GATE_BLOCKED' : 'TWILIO_ERROR',
      };
    }

    const callData = { sid: callRes.sid || '' };

    // 5. Track the call
    const session: CallSession = {
      callId,
      callSid: callData.sid,
      roomName,
      phone: e164Phone,
      recipientName: request.recipientName,
      userId: request.userId,
      personaId,
      purpose: request.purpose,
      objective: request.objective,
      callType: request.callType || 'general',
      status: 'initiating',
      startedAt: new Date(),
    };

    activeCalls.set(callId, session);

    // Set up call event handlers
    bridge.on('callStarted', (event: { callSid: string; roomName: string }) => {
      if (event.roomName === roomName) {
        session.status = 'connected';
        session.connectedAt = new Date();
        callEmitter.emit('connected', session);
        log.info({ callId, callSid: event.callSid }, '✅ Call connected');
      }
    });

    bridge.on('callEnded', (event: { callSid: string }) => {
      if (session.callSid === event.callSid) {
        session.status = 'ended';
        session.endedAt = new Date();
        if (session.connectedAt) {
          session.duration = Math.round(
            (session.endedAt.getTime() - session.connectedAt.getTime()) / 1000
          );
        }
        callEmitter.emit('ended', session);
        log.info({ callId, duration: session.duration }, '📴 Call ended');

        // Clean up after delay
        setTimeout(() => activeCalls.delete(callId), 60000);
      }
    });

    log.info(
      { callId, callSid: callData.sid, roomName },
      `✅ Conversational call initiated as ${personaName}`
    );

    return {
      success: true,
      message: `Call initiated. Room: ${roomName}`,
      callSid: callData.sid,
      roomName,
    };
  } catch (error) {
    log.error({ error: String(error), callId }, '❌ Conversational call error');
    return {
      success: false,
      message: `Failed to initiate call: ${error}`,
      error: 'SYSTEM_ERROR',
    };
  }
}

/**
 * Record the outcome of a call (called by agent when conversation ends)
 */
export function recordCallOutcome(
  callId: string,
  outcome: {
    success: boolean;
    summary?: string;
    extractedData?: Record<string, unknown>;
  }
): void {
  const session = activeCalls.get(callId);
  if (!session) {
    log.warn({ callId }, 'Attempted to record outcome for unknown call');
    return;
  }

  session.outcome = outcome;
  callEmitter.emit('outcome', session);

  log.info(
    { callId, success: outcome.success, summaryLen: outcome.summary?.length },
    '📝 Call outcome recorded'
  );
}

// ============================================================================
// UTILITIES
// ============================================================================

function generateCallId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `${timestamp}_${random}`;
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `***${digits.slice(-4)}`;
}

// ============================================================================
// EXPORTS
// ============================================================================

export default {
  makeConversationalCall,
  recordCallOutcome,
  getCallSession,
  getActiveCalls,
  isConversationalCallingConfigured,
  onCallEvent,
};
