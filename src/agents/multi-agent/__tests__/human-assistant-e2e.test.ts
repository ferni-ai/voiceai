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
import { setImmediate } from 'node:timers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';

const mockDialGatedSip = vi.hoisted(() => vi.fn());
const mockExtractEmbedding = vi.hoisted(() => vi.fn());
const mockCompareEmbeddings = vi.hoisted(() => vi.fn());
const mockIdentifyHousehold = vi.hoisted(() => vi.fn());
const mockTriggerVoiceCallback = vi.hoisted(() => vi.fn());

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

function makePcmFrame(samples: number, amp = 8000): Int16Array {
  const buf = new Int16Array(samples);
  for (let i = 0; i < samples; i++) {
    buf[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / 16000) * amp);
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

    // Mom speaks again (secondary speaker): locked as a guest at 500ms, then matched via the
    // gallery once 1s of her own audio is in the ring
    for (let i = 0; i < 55; i++) {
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

  /** Pure 2-band spectral cosine diarizer mirroring Rust MultiSpeakerDiarizer math on real PCM. */
  function makeSpectralDiarizer() {
    const slots: Array<{ label: string; vec: [number, number] }> = [];
    const embed = (pcm: Float32Array): [number, number] => {
      // DFT energy at 150 Hz (owner band) vs 350 Hz (guest band) — exact integer cycles per 20ms frame
      let c1 = 0;
      let s1 = 0;
      let c2 = 0;
      let s2 = 0;
      for (let i = 0; i < pcm.length; i++) {
        const v = pcm[i] ?? 0;
        const a1 = (2 * Math.PI * 150 * i) / 16000;
        const a2 = (2 * Math.PI * 350 * i) / 16000;
        c1 += v * Math.cos(a1);
        s1 += v * Math.sin(a1);
        c2 += v * Math.cos(a2);
        s2 += v * Math.sin(a2);
      }
      const e1 = Math.hypot(c1, s1);
      const e2 = Math.hypot(c2, s2);
      const norm = Math.hypot(e1, e2) || 1;
      return [e1 / norm, e2 / norm];
    };
    const cos = (a: [number, number], b: [number, number]) => a[0] * b[0] + a[1] * b[1];
    return {
      enrollNamed(label: string, pcmF32: Float32Array): boolean {
        const vec = embed(pcmF32);
        const existing = slots.find((s) => s.label === label);
        if (existing) existing.vec = vec;
        else slots.push({ label, vec });
        return true;
      },
      processWindow(pcmF32: Float32Array) {
        const vec = embed(pcmF32);
        if (slots.length === 0) {
          slots.push({ label: 'SPEAKER_00', vec });
          return {
            activeSpeaker: 'SPEAKER_00',
            overlapDetected: false,
            confidence: 1,
            speakerCount: 1,
          };
        }
        const scored = slots
          .map((s) => ({ label: s.label, sim: cos(vec, s.vec) }))
          .sort((a, b) => b.sim - a.sim);
        const best = scored[0]!;
        const second = scored[1];
        if (second && best.sim >= 0.62 && second.sim >= 0.62 && best.sim - second.sim <= 0.08) {
          return {
            activeSpeaker: best.label,
            secondarySpeaker: second.label,
            overlapDetected: true,
            confidence: best.sim,
            speakerCount: slots.length,
          };
        }
        return {
          activeSpeaker: best.label,
          secondarySpeaker: null,
          overlapDetected: false,
          confidence: best.sim,
          speakerCount: slots.length,
        };
      },
      reset() {
        slots.length = 0;
      },
    };
  }

  /** Let the deferred diarizer step for the frame just fed run before the next frame. */
  const settle = (): Promise<void> =>
    new Promise((resolve) => {
      setImmediate(resolve);
    });

  function makeTonePcm(freqHz: number, samples: number, amp = 8000): Int16Array {
    const buf = new Int16Array(samples);
    for (let i = 0; i < samples; i++) {
      buf[i] = Math.round(Math.sin((2 * Math.PI * freqHz * i) / 16000) * amp);
    }
    return buf;
  }

  function mixPcm(a: Int16Array, b: Int16Array): Int16Array {
    const len = Math.min(a.length, b.length);
    const out = new Int16Array(len);
    for (let i = 0; i < len; i++) out[i] = Math.round(((a[i] ?? 0) + (b[i] ?? 0)) * 0.5);
    return out;
  }

  it('E2E 4a: enrolling a distinct voice as Mom still lets the owner unlock when speaking alone', async () => {
    const { tryCreateNativeMultiSpeakerTracker } =
      await import('../multi-speaker-overlap-bridge.js');
    process.env.VOICEPRINT_ROOM_ATTRIBUTION = 'on';
    const session = {};
    const sessionId = 'sess-vp-distinct-mom';
    const release = noteLiveSession(session, sessionId, { name: 'room-vp-4a' });
    const tracker = tryCreateNativeMultiSpeakerTracker(makeSpectralDiarizer());
    const detach = installRoomVoiceprintTracker(
      session,
      sessionId,
      'uid-owner-1',
      process.env,
      tracker
    );
    expect(detach).not.toBeNull();

    // Owner speaks first (150 Hz) -> SPEAKER_00 registered
    for (let i = 0; i < 60; i++) {
      feedRoomVoiceprintFrame(session, makeTonePcm(150, 320), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: i * 20,
      });
      // eslint-disable-next-line no-await-in-loop -- the deferred step runs before the next frame
      await settle();
    }

    // Mom speaks (distinct 350 Hz, 4s enrollment window) and is enrolled as Mom
    mockExtractEmbedding.mockResolvedValue({
      embedding: [0.1, 0.9, 0.2],
      confidence: 0.95,
      method: 'ecapa-tdnn-onnx',
    });
    mockCompareEmbeddings.mockResolvedValue(0.2);
    for (let i = 0; i < 200; i++) {
      feedRoomVoiceprintFrame(session, makeTonePcm(350, 320), {
        isSecondarySpeaker: true,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 1500 + i * 20,
      });
      // eslint-disable-next-line no-await-in-loop -- the deferred step runs before the next frame
      await settle();
    }
    const rememberDef = groupTools.find((t) => t.id === 'rememberVoiceprint')!;
    const rememberTool = rememberDef.create({
      userId: 'uid-owner-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    }) as {
      execute: (args: unknown, opts: unknown) => Promise<string>;
    };
    await rememberTool.execute({ name: 'Mom', relationship: 'mom' }, { ctx: { session } });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);

    // Owner resumes speaking alone (150 Hz) for 1.8s -> 1s window clears Mom and >= 700ms unlocks owner
    for (let i = 0; i < 90; i++) {
      feedRoomVoiceprintFrame(session, makeTonePcm(150, 320), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 7000 + i * 20,
      });
      // eslint-disable-next-line no-await-in-loop -- the deferred step runs before the next frame
      await settle();
    }
    expect(getActiveRoomSpeaker(sessionId)?.isOwner).toBe(true);
    expect(speakerIsAccountOwner(sessionId)).toBe(true);

    detach?.();
    release();
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 4b: real two-voice mix reports simultaneous overlap and keeps owner consent locked', async () => {
    const { tryCreateNativeMultiSpeakerTracker } =
      await import('../multi-speaker-overlap-bridge.js');
    process.env.VOICEPRINT_ROOM_ATTRIBUTION = 'on';
    const session = {};
    const sessionId = 'sess-vp-mix-overlap';
    const release = noteLiveSession(session, sessionId, { name: 'room-vp-4b' });
    const diarizer = makeSpectralDiarizer();
    const tracker = tryCreateNativeMultiSpeakerTracker(diarizer)!;
    const detach = installRoomVoiceprintTracker(
      session,
      sessionId,
      'uid-owner-1',
      process.env,
      tracker
    );

    // Register owner (150 Hz) and enroll Mom (350 Hz, clean 4s ring)
    for (let i = 0; i < 60; i++) {
      feedRoomVoiceprintFrame(session, makeTonePcm(150, 320), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: i * 20,
      });
      // eslint-disable-next-line no-await-in-loop -- the deferred step runs before the next frame
      await settle();
    }
    mockExtractEmbedding.mockResolvedValue({
      embedding: [0.1, 0.9, 0.2],
      confidence: 0.95,
      method: 'ecapa-tdnn-onnx',
    });
    mockCompareEmbeddings.mockResolvedValue(0.2);
    for (let i = 0; i < 200; i++) {
      feedRoomVoiceprintFrame(session, makeTonePcm(350, 320), {
        isSecondarySpeaker: true,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 1500 + i * 20,
      });
      // eslint-disable-next-line no-await-in-loop -- the deferred step runs before the next frame
      await settle();
    }
    const rememberDef = groupTools.find((t) => t.id === 'rememberVoiceprint')!;
    const rememberTool = rememberDef.create({
      userId: 'uid-owner-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    }) as {
      execute: (args: unknown, opts: unknown) => Promise<string>;
    };
    await rememberTool.execute({ name: 'Mom', relationship: 'mom' }, { ctx: { session } });
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);

    // Feed a real 50/50 two-voice mix (150 Hz + 350 Hz) for 1.5s -> overlap detected, owner stays locked
    const mixedFrame = mixPcm(makeTonePcm(150, 320), makeTonePcm(350, 320));
    const mixWindow = mixPcm(makeTonePcm(150, 16000), makeTonePcm(350, 16000));
    const mixFloat = Float32Array.from(mixWindow, (s) => s / 32768);
    expect(tracker.observeAudioWindow(mixFloat).frame.overlapDetected).toBe(true);
    for (let i = 0; i < 75; i++) {
      feedRoomVoiceprintFrame(session, mixedFrame, {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 7000 + i * 20,
      });
      // eslint-disable-next-line no-await-in-loop -- the deferred step runs before the next frame
      await settle();
    }
    expect(isVoiceprintNonOwnerActive(sessionId)).toBe(true);
    expect(speakerIsAccountOwner(sessionId)).toBe(false);

    detach?.();
    release();
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 4c: missing SPEAKER_MODEL_PATH reports no overlap, lets owner unlock, and warns once per process', async () => {
    vi.resetModules();
    const warnSpy = vi.fn();
    vi.doMock('../../../utils/safe-logger.js', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
      return {
        ...actual,
        createLogger: (ctx: Record<string, unknown> = {}) => {
          const base = actual.createLogger(ctx);
          return { ...base, warn: warnSpy };
        },
      };
    });
    try {
      const bridge = await import('../multi-speaker-overlap-bridge.js');
      const envWithoutModel: Record<string, string | undefined> = { ...process.env };
      delete envWithoutModel.SPEAKER_MODEL_PATH;

      const t1 = bridge.tryCreateNativeMultiSpeakerTracker(undefined, envWithoutModel);
      const t2 = bridge.tryCreateNativeMultiSpeakerTracker(undefined, envWithoutModel);
      expect(t1).toBeNull();
      expect(t2).toBeNull();
      expect(
        bridge.stepThrottledOverlap(t1, () => new Float32Array(320), 1000, {
          lastOverlapAt: -Infinity,
        })
      ).toBeNull();
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.doUnmock('../../../utils/safe-logger.js');
      vi.resetModules();
    }
  });

  it('E2E 4d: reuses one per-process verified speaker model across trackers without re-hashing', async () => {
    vi.resetModules();
    const modelPath = '/models/ecapa-verified.onnx';
    let verifyCalls = 0;
    let cached: { readonly ok: true; readonly path: string } | null = null;
    const ctorPaths: Array<string | undefined> = [];

    vi.doMock('../../../services/voice/speaker-embedding-worker.js', () => ({
      checkSpeakerModelConfig: () => null,
      getCachedVerifiedSpeakerModel: () => cached,
      getVerifiedSpeakerModel: async () => {
        verifyCalls += 1;
        cached = { ok: true, path: modelPath };
        return cached;
      },
    }));

    const fakeNativeMod = {
      NativeMultiSpeakerDiarizer: class {
        readonly usingOnnx = true;
        constructor(_threshold?: number, onnxModelPath?: string) {
          ctorPaths.push(onnxModelPath);
        }
        enrollNamed = () => true;
        processWindow = () => ({
          activeSpeaker: 'SPEAKER_00',
          secondarySpeaker: null,
          overlapDetected: false,
          confidence: 0.95,
          speakerCount: 1,
        });
        reset = () => {};
      },
    };

    try {
      const bridge = await import('../multi-speaker-overlap-bridge.js');
      const env: Record<string, string | undefined> = { SPEAKER_MODEL_PATH: modelPath };

      // First tracker verifies once off the main thread
      const t1 = await bridge.tryCreateNativeMultiSpeakerTrackerAsync(env, fakeNativeMod);
      expect(t1).not.toBeNull();
      expect(verifyCalls).toBe(1);

      // Second tracker reuses cached verification synchronously without re-hashing
      const t2 = bridge.tryCreateNativeMultiSpeakerTracker(undefined, env, fakeNativeMod);
      expect(t2).not.toBeNull();
      expect(verifyCalls).toBe(1);
      expect(ctorPaths).toEqual([modelPath, modelPath]);
    } finally {
      vi.doUnmock('../../../services/voice/speaker-embedding-worker.js');
      vi.resetModules();
    }
  });

  it('E2E 4e: native diarizer reporting usingOnnx=false returns null, warns once, and reports no overlap', async () => {
    vi.resetModules();
    const warnSpy = vi.fn();
    const modelPath = '/models/ecapa-corrupt.onnx';

    vi.doMock('../../../utils/safe-logger.js', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
      return {
        ...actual,
        createLogger: (ctx: Record<string, unknown> = {}) => {
          const base = actual.createLogger(ctx);
          return { ...base, warn: warnSpy };
        },
      };
    });
    vi.doMock('../../../services/voice/speaker-embedding-worker.js', () => ({
      checkSpeakerModelConfig: () => null,
      getCachedVerifiedSpeakerModel: () => ({ ok: true, path: modelPath }),
      getVerifiedSpeakerModel: async () => ({ ok: true, path: modelPath }),
    }));

    const dspFallbackNativeMod = {
      NativeMultiSpeakerDiarizer: class {
        readonly usingOnnx = false;
        enrollNamed = () => true;
        processWindow = () => ({
          activeSpeaker: 'Mom',
          secondarySpeaker: 'Owner',
          overlapDetected: true,
          confidence: 0.9,
          speakerCount: 2,
        });
        reset = () => {};
      },
    };

    try {
      const bridge = await import('../multi-speaker-overlap-bridge.js');
      const env: Record<string, string | undefined> = { SPEAKER_MODEL_PATH: modelPath };

      const t1 = await bridge.tryCreateNativeMultiSpeakerTrackerAsync(env, dspFallbackNativeMod);
      const t2 = bridge.tryCreateNativeMultiSpeakerTracker(undefined, env, dspFallbackNativeMod);
      expect(t1).toBeNull();
      expect(t2).toBeNull();
      expect(
        bridge.stepThrottledOverlap(t1, () => new Float32Array(320), 1000, {
          lastOverlapAt: -Infinity,
        })
      ).toBeNull();
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.doUnmock('../../../services/voice/speaker-embedding-worker.js');
      vi.doUnmock('../../../utils/safe-logger.js');
      vi.resetModules();
    }
  });

  it('E2E 4f: MULTI_SPEAKER_ROOM_CHANGE logs only when speaker count changes', async () => {
    vi.resetModules();
    const infoSpy = vi.fn();

    vi.doMock('../../../utils/safe-logger.js', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
      return {
        ...actual,
        createLogger: (ctx: Record<string, unknown> = {}) => {
          const base = actual.createLogger(ctx);
          return { ...base, info: infoSpy };
        },
      };
    });

    try {
      const trackerMod = await import('../room-voiceprint-tracker.js');
      const bridgeMod = await import('../multi-speaker-overlap-bridge.js');
      const roomChangeLogs = () =>
        infoSpy.mock.calls.filter((call) => call[1] === 'MULTI_SPEAKER_ROOM_CHANGE');

      const frames = [
        {
          activeSpeaker: 'Mom',
          secondarySpeaker: 'Owner',
          overlapDetected: true,
          confidence: 0.9,
          speakerCount: 2,
        },
        {
          activeSpeaker: 'Mom',
          secondarySpeaker: 'Owner',
          overlapDetected: true,
          confidence: 0.9,
          speakerCount: 2,
        },
        {
          activeSpeaker: 'Mom',
          secondarySpeaker: 'Owner',
          overlapDetected: true,
          confidence: 0.9,
          speakerCount: 2,
        },
        {
          activeSpeaker: 'Dad',
          secondarySpeaker: 'Mom',
          overlapDetected: true,
          confidence: 0.9,
          speakerCount: 3,
        },
        {
          activeSpeaker: 'SPEAKER_00',
          secondarySpeaker: null,
          overlapDetected: false,
          confidence: 0.95,
          speakerCount: 1,
        },
        {
          activeSpeaker: 'Mom',
          secondarySpeaker: 'Owner',
          overlapDetected: true,
          confidence: 0.9,
          speakerCount: 2,
        },
      ];
      let frameIdx = 0;
      const stubTracker = bridgeMod.tryCreateNativeMultiSpeakerTracker({
        enrollNamed: () => true,
        processWindow: () => frames[Math.min(frameIdx++, frames.length - 1)]!,
        reset: () => {},
        usingOnnx: true,
      });
      expect(stubTracker).not.toBeNull();

      const session = {};
      const sessionId = 'sess-vp-room-change-log';
      const detach = trackerMod.installRoomVoiceprintTracker(
        session,
        sessionId,
        'uid-owner-1',
        { ...process.env, VOICEPRINT_ROOM_ATTRIBUTION: 'on' },
        stubTracker
      );
      expect(detach).not.toBeNull();

      // Fill ring with 1s of audio (50 frames of 320 samples) without VAD so step starts on first voiced frame
      const pcm = makeTonePcm(150, 320);
      for (let i = 0; i < 50; i++) {
        trackerMod.feedRoomVoiceprintFrame(session, pcm, {
          isSecondarySpeaker: false,
          hasVoiceActivity: false,
          frameDurationMs: 20,
          nowMs: i * 20,
        });
        // eslint-disable-next-line no-await-in-loop -- the deferred step runs before the next frame
        await settle();
      }

      // 3 overlap frames at count=2 -> 1 log
      for (let step = 0; step < 3; step++) {
        trackerMod.feedRoomVoiceprintFrame(session, pcm, {
          isSecondarySpeaker: false,
          hasVoiceActivity: true,
          frameDurationMs: 20,
          nowMs: 2000 + step * 700,
        });
        // eslint-disable-next-line no-await-in-loop -- the deferred step runs before the next frame
        await settle();
      }
      expect(roomChangeLogs()).toHaveLength(1);

      // Count changes to 3 -> 2 logs
      trackerMod.feedRoomVoiceprintFrame(session, pcm, {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 4100,
      });
      await settle();
      expect(roomChangeLogs()).toHaveLength(2);

      // Drop to 1 speaker (no overlap) -> still 2 logs
      trackerMod.feedRoomVoiceprintFrame(session, pcm, {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 4800,
      });
      await settle();
      expect(roomChangeLogs()).toHaveLength(2);

      // Return to 2 speakers (overlap) -> 3 logs
      trackerMod.feedRoomVoiceprintFrame(session, pcm, {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 5500,
      });
      await settle();
      expect(roomChangeLogs()).toHaveLength(3);

      detach?.();
    } finally {
      vi.doUnmock('../../../utils/safe-logger.js');
      vi.resetModules();
    }
  });
});
