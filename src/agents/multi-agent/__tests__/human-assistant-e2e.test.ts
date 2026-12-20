/**
 * End-to-End Human Assistant Validation Suite
 *
 * Proves all three human-assistant capabilities end-to-end:
 * 1. Real-time mid-call outreach, background task, and inbound SMS outcomes
 *    (owner-room agent targeting, spoof-resistant data channel listener, serialized
 *    call-alert queue, dropped-alert ChatContext preservation).
 * 2. Multi-party live rooms ("Call my mom and bring her in") — flag-gated SIP join
 *    into the active room, TalkerLedger speaker attribution, and owner-only consent lock.
 * 3. Single-mic multi-speaker voiceprint attribution & in-call enrollment — audio ring,
 *    `rememberVoiceprint` tool via port, live gallery match, ChatContext cue, and consent lock.
 */
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';

const mockDialGatedSip = vi.hoisted(() => vi.fn());
const mockExtractEmbedding = vi.hoisted(() => vi.fn());
const mockCompareEmbeddings = vi.hoisted(() => vi.fn());
const mockIdentifyHousehold = vi.hoisted(() => vi.fn());
const mockTriggerVoiceCallback = vi.hoisted(() => vi.fn());
const mockLog = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
  error: vi.fn(),
}));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const logger = { ...mockLog, child: () => logger };
  return { ...actual, createLogger: () => logger };
});

vi.mock('../../../services/outreach/delivery/index.js', () => ({
  dialGatedSipParticipant: mockDialGatedSip,
}));

vi.mock('../../../services/voice-memory-enhanced.js', () => ({
  extractSpeakerEmbedding: mockExtractEmbedding,
  compareSpeakerEmbeddings: mockCompareEmbeddings,
}));

vi.mock('../../../services/voice/voice-household.js', () => ({
  identifyHouseholdSpeaker: mockIdentifyHousehold,
}));

vi.mock('../../voice-agent-entry/caller-recognition.js', () => ({
  sessionIsVerifiedOwner: () => true,
}));

vi.mock('../../../tools/domains/simple-utilities/voice-callbacks.js', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../../tools/domains/simple-utilities/voice-callbacks.js')
    >();
  return {
    ...actual,
    triggerVoiceCallback: mockTriggerVoiceCallback,
  };
});

import { ParticipantKind, RoomEvent } from '@livekit/rtc-node';
import { noteLiveSession } from '../../../tools/registry/live-session.js';
import { outreachConfirmListeners } from '../../../tools/domains/communication/outreach/outreach-confirm.js';
import { definitions as groupTools } from '../../../tools/domains/group-conversation/index.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { resultRoomName, roomToTell } from '../../../services/outreach/owner-room.js';
import { createCallAlertSpeaker } from '../../shared/call-alerts.js';
import { installHumanAssistantBehaviors } from '../human-assistant-wiring.js';
import { installLiveAssistantUpdates } from '../live-assistant-updates.js';
import {
  cleanupSessionFrontierRuntime,
  recordSessionAssistantUpdate,
} from '../frontier-voice-runtime.js';
import { withFrontierTurnNote } from '../../personas/caller-turn.js';
import {
  feedRoomVoiceprintFrame,
  getActiveRoomSpeaker,
  installRoomVoiceprintTracker,
  isVoiceprintNonOwnerActive,
} from '../room-voiceprint-tracker.js';
import { speakerIsAccountOwner } from '../live-call-behaviors.js';
import {
  groupHearingFor,
  hasActiveGroupGuest,
  hearGroupCall,
} from '../../group-conversation/group-hearing.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { sha256Of } from '../../../services/voice/__tests__/speaker-model-fixture.js';

const WAVEFORM_MODEL_PATH = join(
  __dirname,
  '../../../services/voice/__tests__/fixtures/waveform-contract.onnx'
);

function makePcmFrame(samples: number, amp = 8000): Int16Array {
  const buf = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    buf[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / 16000) * amp);
  }
  return buf;
}

/** Orthogonal harmonic basis whose 64-sample period divides 192, 320, 16000, and 64000 evenly. */
function makeOrthogonalVoiceFrame(samples: number, harmonic: 1 | 2, amp = 12000): Int16Array {
  const buf = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    buf[i] = Math.round(Math.sin((2 * Math.PI * harmonic * i) / 64) * amp);
  }
  return buf;
}

function makeMixedVoiceFrame(samples: number, amp = 12000): Int16Array {
  const buf = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    const a = Math.sin((2 * Math.PI * 1 * i) / 64);
    const b = Math.sin((2 * Math.PI * 2 * i) / 64);
    buf[i] = Math.round(0.5 * (a + b) * amp);
  }
  return buf;
}

describe('Human Assistant E2E — Live Outcomes, Multi-Party Rooms & Voiceprints', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...savedEnv };
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it('E2E 1: delivers mid-call outreach/SMS outcomes to owner + agent, blocks spoofing, serializes alerts, and preserves cut alerts in ChatContext', async () => {
    process.env.CALL_RESULT_LIVE_REPORT = 'on';
    process.env.CALL_LIVE_RELAY = 'on';
    process.env.LIVE_ASSISTANT_UPDATES = 'on';

    // 1a. owner-room includes the LiveKit agent participant, never guests
    const rooms = {
      listRooms: vi.fn(async () => [{ sid: 'RM_owner_1' }]),
      listParticipants: vi.fn(async () => [
        { identity: 'uid-owner-1' },
        { identity: 'agent-ferni-7' },
        { identity: 'guest_mom_1' },
      ]),
    };
    const req = {
      userId: 'uid-owner-1',
      originalSessionId: 'sess-e2e-1',
      originalRoomName: 'room-owner-1',
      originalRoomSid: 'RM_owner_1',
    };
    const target = await roomToTell(rooms, resultRoomName(req) ?? '', req, 'call-1');
    expect(target).toEqual({
      room: 'room-owner-1',
      options: { destinationIdentities: ['uid-owner-1', 'agent-ferni-7'] },
    });

    // 1b. Live room data channel listener receives Server SDK updates and rejects client-spoofed packets
    const fakeRoom = new EventEmitter();
    const sessionEmitter = new EventEmitter();
    const session = Object.assign(sessionEmitter, {
      userState: 'listening',
      agentState: 'listening',
    }) as Parameters<typeof installLiveAssistantUpdates>[0]['session'];
    const cleanups: Array<() => void> = [];
    const detach = installLiveAssistantUpdates(
      {
        session,
        sessionWithEvents: sessionEmitter,
        sessionEventHandlers: [],
        sessionId: 'sess-e2e-1',
        userId: 'uid-owner-1',
        cleanupFunctions: cleanups,
      },
      process.env,
      fakeRoom
    );
    expect(detach).not.toBeNull();

    const encode = (obj: unknown) => new TextEncoder().encode(JSON.stringify(obj));

    // Spoofed guest packet must be ignored
    fakeRoom.emit(
      'dataReceived',
      encode({
        type: 'on_behalf_call_complete',
        callId: 'spoof-1',
        contactName: 'Bank',
        outcome: 'Approved',
      }),
      { identity: 'guest_mom_1' }
    );
    expect(mockTriggerVoiceCallback).not.toHaveBeenCalled();

    // Legitimate Server SDK packet (participant === undefined) with `outcome` field
    const legitPayload = encode({
      type: 'on_behalf_call_complete',
      callId: 'call-99',
      contactName: 'Dr. Patel',
      status: 'completed',
      outcome: 'Confirmed Tuesday at 2 PM',
    });
    fakeRoom.emit('dataReceived', legitPayload, undefined);
    fakeRoom.emit('dataReceived', legitPayload, undefined); // duplicate must be deduped

    // Legitimate inbound SMS reply packet
    fakeRoom.emit(
      'dataReceived',
      encode({
        type: 'inbound_sms_reply',
        eventId: 'SM_123',
        contactName: 'Mom',
        summary: 'Running 5 minutes late!',
      }),
      undefined
    );

    expect(mockTriggerVoiceCallback).toHaveBeenCalledTimes(2);
    expect(mockTriggerVoiceCallback.mock.calls[0]?.[0]?.message).toContain(
      'Confirmed Tuesday at 2 PM'
    );
    expect(mockTriggerVoiceCallback.mock.calls[1]?.[0]?.message).toContain(
      'Mom just texted back: "Running 5 minutes late!"'
    );

    // 1c. Serialized call-alert speaker + dropped-alert preservation in ChatContext
    const order: string[] = [];
    const dropped: string[] = [];
    let callCount = 0;
    const alertSession = Object.assign(new EventEmitter(), {
      userState: 'listening',
      agentState: 'listening',
      generateReply: vi.fn((_opts: { instructions: string }) => {
        callCount += 1;
        const idx = callCount;
        order.push(`start-${idx}`);
        const handle = {
          interrupted: idx >= 2, // second alert gets cut off twice -> dropped
          addDoneCallback: (cb: () => void) => {
            setTimeout(() => {
              order.push(`end-${idx}`);
              cb();
            }, 15);
          },
        };
        return handle;
      }),
    });
    const speakAlert = createCallAlertSpeaker(alertSession, {
      sessionId: 'sess-e2e-1',
      quietWaitMs: 50,
      answerStartMs: 20,
      replyWaitMs: 200,
      onDropped: (e) => {
        dropped.push(e.message);
        recordSessionAssistantUpdate('sess-e2e-1', e.message);
      },
    });
    await Promise.all([
      speakAlert({
        type: 'call_outcome',
        userId: 'uid-owner-1',
        message: 'First update',
        priority: 'high',
      }),
      speakAlert({
        type: 'call_outcome',
        userId: 'uid-owner-1',
        message: 'Cut update preserved',
        priority: 'high',
      }),
    ]);
    // Serialized: first must finish before second starts
    expect(order[0]).toBe('start-1');
    expect(order[1]).toBe('end-1');
    expect(order[2]).toBe('start-2');
    expect(dropped).toEqual(['Cut update preserved']);

    // Next LLM turn ChatContext receives the preserved updates as developer notes
    const ctx = llm.ChatContext.empty();
    const enriched = withFrontierTurnNote(ctx, 'sess-e2e-1');
    const devNotes = enriched.items
      .filter((i) => i.type === 'message' && i.role === 'developer')
      .map((i) => (i as { textContent?: string }).textContent ?? '')
      .join('\n');
    expect(devNotes).toContain('Confirmed Tuesday at 2 PM');
    expect(devNotes).toContain('Cut update preserved');

    detach?.();
    cleanupSessionFrontierRuntime('sess-e2e-1');
  });

  it('E2E 2: inviteParticipant dials Mom into the active room when GROUP_CALL=on, attributes speakers, and locks owner consent', async () => {
    const portEmitter = new EventEmitter();
    const portCleanups: Array<() => void> = [];
    const bootSession: Parameters<typeof installHumanAssistantBehaviors>[0]['session'] =
      Object.assign(Object.create(null), { input: { audio: null } });
    installHumanAssistantBehaviors({
      session: bootSession,
      sessionWithEvents: portEmitter,
      sessionEventHandlers: [],
      sessionId: 'sess-port-boot',
      userId: 'uid-owner-1',
      cleanupFunctions: portCleanups,
    });
    for (const fn of portCleanups) fn();
    const session = { input: { audio: null }, agentState: 'listening' };
    const confirmListeners = outreachConfirmListeners(session);
    const release = noteLiveSession(session, 'sess-group-1', {
      name: 'room-group-1',
      sid: 'RM_g1',
    });
    const inviteDef = groupTools.find((t) => t.id === 'inviteParticipant');
    if (!inviteDef) throw new Error('inviteParticipant tool missing');

    // Off by default: refuses safely without dialing
    delete process.env.GROUP_CALL;
    const toolCtx = { userId: 'uid-owner-1', agentId: 'ferni', agentDisplayName: 'Ferni' };
    const toolOff = inviteDef.create(toolCtx) as {
      execute: (args: unknown, opts: unknown) => Promise<string>;
    };
    const refused = await toolOff.execute(
      { name: 'Mom', phoneNumber: '415-555-0199', relationship: 'mom' },
      { ctx: { session } }
    );
    expect(refused).toContain("can't add Mom");
    expect(mockDialGatedSip).not.toHaveBeenCalled();

    // GROUP_CALL=on: dials SIP guest into the active room
    Object.assign(process.env, {
      GROUP_CALL: 'on',
      LIVEKIT_URL: 'wss://test.livekit.cloud',
      LIVEKIT_API_KEY: 'test-key',
      LIVEKIT_API_SECRET: 'test-secret',
      SIP_TRUNK_ID: 'ST_test_trunk',
    });
    mockDialGatedSip.mockResolvedValue({ participantId: 'SIP_mom_1' });
    const toolOn = inviteDef.create(toolCtx) as {
      execute: (args: unknown, opts: unknown) => Promise<string>;
    };
    const inviteArgs = { name: 'Mom', phoneNumber: '415-555-0199', relationship: 'mom' };
    const preview = await toolOn.execute(inviteArgs, { ctx: { session }, toolCallId: 'inv-1' });
    confirmListeners.onToolsExecuted({ functionCalls: [{ callId: 'inv-1' }] });
    expect(preview).toContain('NOT SENT YET');
    expect(preview).toContain('Mom');
    expect(mockDialGatedSip).not.toHaveBeenCalled();

    confirmListeners.onTranscript({ transcript: 'Yes, go ahead', isFinal: true });
    const dialed = await toolOn.execute(inviteArgs, { ctx: { session }, toolCallId: 'inv-2' });
    expect(dialed).toContain('Ringing Mom');
    expect(mockDialGatedSip).toHaveBeenCalledWith(
      expect.objectContaining({
        roomName: 'room-group-1',
        phone: '+14155550199',
        options: expect.objectContaining({
          participantName: 'Mom',
        }),
      })
    );
    expect(mockDialGatedSip.mock.calls[0]?.[0]?.options?.participantIdentity).toMatch(
      /^guest_mom_/
    );

    // Multi-party hearing: hearGroupCall admits SIP guest `guest_mom_*` and locks owner consent
    type HearSetup = Parameters<typeof hearGroupCall>[1];
    type HearCall = Parameters<typeof hearGroupCall>[2];
    const agent: HearSetup['agent'] = {
      chatCtx: llm.ChatContext.empty(),
      updateChatCtx: vi.fn(async () => undefined),
    };
    const groupSession: HearSetup['session'] = Object.assign(new EventEmitter(), {
      input: { audio: null },
      agentState: 'listening',
      userData: { userName: 'Seth' },
      currentAgent: agent,
    });
    const fakeRoomEmitter = Object.assign(new EventEmitter(), {
      remoteParticipants: new Map(),
    });
    const fakeRoom: HearCall['room'] = fakeRoomEmitter;
    const persona = { cleanup: vi.fn(async () => undefined) };

    hearGroupCall(
      persona,
      { session: groupSession, agent },
      { room: fakeRoom, userParticipant: { identity: 'uid-owner-1' } },
      'sess-group-1'
    );
    expect(hasActiveGroupGuest('sess-group-1')).toBe(false);
    expect(speakerIsAccountOwner('sess-group-1')).toBe(true);

    const momParticipant = {
      identity: 'guest_mom_1',
      name: 'Mom',
      kind: ParticipantKind.SIP,
      trackPublications: new Map(),
    };
    fakeRoomEmitter.emit(RoomEvent.ParticipantConnected, momParticipant);
    expect(hasActiveGroupGuest('sess-group-1')).toBe(true);
    expect(groupHearingFor(groupSession)?.hasActiveGuest?.()).toBe(true);
    expect(speakerIsAccountOwner('sess-group-1')).toBe(false);

    fakeRoomEmitter.emit(RoomEvent.ParticipantDisconnected, momParticipant);
    expect(hasActiveGroupGuest('sess-group-1')).toBe(false);
    expect(speakerIsAccountOwner('sess-group-1')).toBe(true);

    await persona.cleanup();
    release();
  });

  it('E2E 3: single-mic voiceprint tracker enrolls Mom via rememberVoiceprint tool, recognizes her live, cues ChatContext, and locks owner consent', async () => {
    process.env.VOICEPRINT_ROOM_ATTRIBUTION = 'on';
    const session = {};
    const sessionId = 'sess-vp-1';
    const release = noteLiveSession(session, sessionId, { name: 'room-vp-1' });
    const detach = installRoomVoiceprintTracker(session, sessionId, 'uid-owner-1', process.env);
    expect(detach).not.toBeNull();

    const momEmbedding = {
      embedding: [0.9, 0.1, 0.2],
      confidence: 0.94,
      method: 'ecapa-tdnn-onnx',
    };
    mockExtractEmbedding.mockResolvedValue(momEmbedding);
    mockCompareEmbeddings.mockResolvedValue(0.91);
    mockIdentifyHousehold.mockResolvedValue(null);

    // Feed 1.5s of audio into the rolling 16 kHz ring
    for (let i = 0; i < 75; i++) {
      feedRoomVoiceprintFrame(session, makePcmFrame(320), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: i * 20,
      });
    }

    // Enroll Mom live via the rememberVoiceprint tool (through voiceprint-port.ts)
    const rememberDef = groupTools.find((t) => t.id === 'rememberVoiceprint');
    if (!rememberDef) throw new Error('rememberVoiceprint tool missing');
    const rememberTool = rememberDef.create({
      userId: 'uid-owner-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    }) as {
      execute: (args: unknown, opts: unknown) => Promise<string>;
    };
    const enrollReply = await rememberTool.execute(
      { name: 'Mom', relationship: 'mom' },
      { ctx: { session } }
    );
    expect(enrollReply).toContain('Mom');
    expect(enrollReply).toContain('voiceprint');
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(speakerIsAccountOwner(sessionId)).toBe(false);

    // Owner resumes talking for >= 700ms -> unlocks owner consent
    for (let i = 0; i < 40; i++) {
      feedRoomVoiceprintFrame(session, makePcmFrame(320), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 2000 + i * 20,
      });
    }
    expect(getActiveRoomSpeaker(sessionId)?.isOwner).toBe(true);
    expect(speakerIsAccountOwner(sessionId)).toBe(true);

    // Mom speaks again (secondary speaker >= 500ms) -> matched via gallery + locked again
    for (let i = 0; i < 30; i++) {
      feedRoomVoiceprintFrame(session, makePcmFrame(320), {
        isSecondarySpeaker: true,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 6000 + i * 20,
      });
    }
    await vi.waitFor(() => {
      expect(getActiveRoomSpeaker(sessionId)?.label).toBe('Mom');
    });
    expect(speakerIsAccountOwner(sessionId)).toBe(false);

    // ChatContext carries the live single-mic voiceprint attribution cue
    const enriched = withFrontierTurnNote(llm.ChatContext.empty(), sessionId);
    const notes = enriched.items
      .filter((i) => i.type === 'message' && i.role === 'developer')
      .map((i) => (i as { textContent?: string }).textContent ?? '')
      .join('\n');
    expect(notes).toContain('Voiceprint match: Mom');

    detach?.();
    release();
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 3b: with ECAPA model and a different voice enrolled as Mom, the owner unlocks', async () => {
    process.env.VOICEPRINT_ROOM_ATTRIBUTION = 'on';
    process.env.SPEAKER_MODEL_PATH = WAVEFORM_MODEL_PATH;
    process.env.SPEAKER_MODEL_SHA256 = sha256Of(WAVEFORM_MODEL_PATH);

    const session = {};
    const sessionId = 'sess-vp-diff-voice';
    const release = noteLiveSession(session, sessionId, { name: 'room-vp-diff' });
    const detach = installRoomVoiceprintTracker(session, sessionId, 'uid-owner-1', process.env);
    expect(detach).not.toBeNull();

    mockExtractEmbedding.mockResolvedValue({
      embedding: [0.1, 0.9, 0.2],
      confidence: 0.94,
      method: 'ecapa-tdnn-onnx',
    });
    mockCompareEmbeddings.mockResolvedValue(0.3);
    mockIdentifyHousehold.mockResolvedValue(null);

    // Owner speaks first (voice 1) so SPEAKER_00 captures the owner's voiceprint in the diarizer.
    for (let i = 0; i < 60; i++) {
      feedRoomVoiceprintFrame(session, makeOrthogonalVoiceFrame(320, 1), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: i * 20,
      });
    }

    // Mom speaks a distinct voice (voice 2) long enough to fill the 4s enroll ring, then enrolls.
    for (let i = 0; i < 205; i++) {
      feedRoomVoiceprintFrame(session, makeOrthogonalVoiceFrame(320, 2), {
        isSecondarySpeaker: true,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 2000 + i * 20,
      });
    }
    const rememberDef = groupTools.find((t) => t.id === 'rememberVoiceprint');
    if (!rememberDef) throw new Error('rememberVoiceprint tool missing');
    const rememberTool = rememberDef.create({
      userId: 'uid-owner-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    }) as { execute: (args: unknown, opts: unknown) => Promise<string> };
    await rememberTool.execute({ name: 'Mom', relationship: 'mom' }, { ctx: { session } });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(speakerIsAccountOwner(sessionId)).toBe(false);

    // Owner resumes speaking alone (voice 1) for > 1.5s -> 1s overlap window is pure owner, unlocks.
    for (let i = 0; i < 90; i++) {
      feedRoomVoiceprintFrame(session, makeOrthogonalVoiceFrame(320, 1), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 8000 + i * 20,
      });
    }
    expect(getActiveRoomSpeaker(sessionId)?.isOwner).toBe(true);
    expect(speakerIsAccountOwner(sessionId)).toBe(true);

    detach?.();
    release();
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 3c: real two-voice mix reports overlap, does not unlock owner, and throttles MULTI_SPEAKER_ROOM_CHANGE logs', async () => {
    process.env.VOICEPRINT_ROOM_ATTRIBUTION = 'on';
    process.env.SPEAKER_MODEL_PATH = WAVEFORM_MODEL_PATH;
    process.env.SPEAKER_MODEL_SHA256 = sha256Of(WAVEFORM_MODEL_PATH);

    const session = {};
    const sessionId = 'sess-vp-overlap-mix';
    const release = noteLiveSession(session, sessionId, { name: 'room-vp-mix' });
    const detach = installRoomVoiceprintTracker(session, sessionId, 'uid-owner-1', process.env);
    expect(detach).not.toBeNull();

    mockExtractEmbedding.mockResolvedValue({
      embedding: [0.1, 0.9, 0.2],
      confidence: 0.94,
      method: 'ecapa-tdnn-onnx',
    });
    mockCompareEmbeddings.mockResolvedValue(0.3);
    mockIdentifyHousehold.mockResolvedValue(null);

    // Owner speaks (voice 1), then Mom speaks (voice 2) for 4s to fill enroll ring and is enrolled.
    for (let i = 0; i < 60; i++) {
      feedRoomVoiceprintFrame(session, makeOrthogonalVoiceFrame(320, 1), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: i * 20,
      });
    }
    for (let i = 0; i < 205; i++) {
      feedRoomVoiceprintFrame(session, makeOrthogonalVoiceFrame(320, 2), {
        isSecondarySpeaker: true,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 2000 + i * 20,
      });
    }
    const rememberDef = groupTools.find((t) => t.id === 'rememberVoiceprint');
    if (!rememberDef) throw new Error('rememberVoiceprint tool missing');
    const rememberTool = rememberDef.create({
      userId: 'uid-owner-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    }) as { execute: (args: unknown, opts: unknown) => Promise<string> };
    await rememberTool.execute({ name: 'Mom', relationship: 'mom' }, { ctx: { session } });
    expect(speakerIsAccountOwner(sessionId)).toBe(false);

    mockLog.info.mockClear();

    // Feed 2.4s (four 600ms overlap windows) of a real two-voice mix (owner + Mom together).
    for (let i = 0; i < 120; i++) {
      feedRoomVoiceprintFrame(session, makeMixedVoiceFrame(320), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 8000 + i * 20,
      });
    }

    // Overlap kept resetting the primary streak -> owner must NOT unlock.
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(speakerIsAccountOwner(sessionId)).toBe(false);

    // MULTI_SPEAKER_ROOM_CHANGE logged once (speakerCount stayed constant across all overlap ticks).
    const roomChangeLogs = mockLog.info.mock.calls.filter(
      (call) => call[1] === 'MULTI_SPEAKER_ROOM_CHANGE'
    );
    expect(roomChangeLogs).toHaveLength(1);
    expect(roomChangeLogs[0]?.[0]).toEqual(expect.objectContaining({ overlapDetected: true }));
    expect(
      (roomChangeLogs[0]?.[0] as { speakerCount?: number })?.speakerCount
    ).toBeGreaterThanOrEqual(2);

    detach?.();
    release();
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 3d: no model path reports no overlap, does not block owner unlock, and warns once per process', async () => {
    delete process.env.SPEAKER_MODEL_PATH;
    delete process.env.SPEAKER_MODEL_SHA256;
    delete process.env.SPEAKER_MODEL_SHA;
    process.env.VOICEPRINT_ROOM_ATTRIBUTION = 'on';

    vi.resetModules();
    mockLog.warn.mockClear();
    mockLog.info.mockClear();

    const freshTracker = await import('../room-voiceprint-tracker.js');
    const s1 = {};
    const s2 = {};
    const d1 = freshTracker.installRoomVoiceprintTracker(
      s1,
      'sess-nomodel-1',
      'uid-1',
      process.env
    );
    const d2 = freshTracker.installRoomVoiceprintTracker(
      s2,
      'sess-nomodel-2',
      'uid-2',
      process.env
    );
    expect(d1).not.toBeNull();
    expect(d2).not.toBeNull();

    for (let i = 0; i < 75; i++) {
      freshTracker.feedRoomVoiceprintFrame(s1, makeMixedVoiceFrame(320), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: i * 20,
      });
    }

    const unavailableWarns = mockLog.warn.mock.calls.filter(
      (call) => call[1] === 'MULTI_SPEAKER_DIARIZER_MODEL_UNAVAILABLE'
    );
    expect(unavailableWarns).toHaveLength(1);
    const overlapLogs = mockLog.info.mock.calls.filter(
      (call) => call[1] === 'MULTI_SPEAKER_ROOM_CHANGE'
    );
    expect(overlapLogs).toHaveLength(0);

    d1?.();
    d2?.();
  });
});
