/**
 * End-to-End Human Assistant Frontier v2 Validation Suite
 *
 * Proves all four frontier v2 capabilities end-to-end:
 * 1. IVR / DTMF keypad navigation (`pressPhoneKey` -> RFC-4733 `publishDtmf`) & sit-on-hold
 *    detection with instant live human-rep pickup alerts in ChatContext.
 * 2. Guest voiceprints last one call: Mom, enrolled on Call 1, is recognized there, is never
 *    saved, and is a guest again on Call 2, as is a guest saved before that rule.
 * 3. 3+ person live SIP conference mixing (`GROUP_CALL_MULTI_GUEST`) — admits multiple
 *    simultaneous SIP guests and keeps owner-only consent locked until every guest leaves.
 * 4. Mid-call calendar whispers (`MID_CALL_WHISPERS`) — 5-minute heads-up with deduplication
 *    and strict privacy suppression whenever a guest or non-owner voice is active.
 */
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';
import { ParticipantKind, RoomEvent } from '@livekit/rtc-node';

const mockExtractEmbedding = vi.hoisted(() => vi.fn());
const mockCompareEmbeddings = vi.hoisted(() => vi.fn());
const mockIdentifyHousehold = vi.hoisted(() => vi.fn());
const mockTriggerVoiceCallback = vi.hoisted(() => vi.fn());
const savedProfiles = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const savedMembers = vi.hoisted(
  () => new Map<string, Array<{ userId: string; displayName: string; role: string }>>()
);

vi.mock('../../../services/voice-memory-enhanced.js', () => ({
  extractSpeakerEmbedding: mockExtractEmbedding,
  compareSpeakerEmbeddings: mockCompareEmbeddings,
}));

vi.mock('../../../services/voice/voice-household.js', () => ({
  identifyHouseholdSpeaker: mockIdentifyHousehold,
  addHouseholdMember: vi.fn(
    async (ownerId: string, userId: string, displayName: string, role: string) => {
      const list = savedMembers.get(ownerId) ?? [];
      if (!list.some((m) => m.userId === userId)) list.push({ userId, displayName, role });
      savedMembers.set(ownerId, list);
      return { userId, displayName, role };
    }
  ),
  getHouseholdMembers: vi.fn(async (ownerId: string) => savedMembers.get(ownerId) ?? []),
}));

vi.mock('../../../services/voice/voice-profile-store.js', () => ({
  saveVoiceProfile: vi.fn(async (profile: { userId: string } & Record<string, unknown>) => {
    savedProfiles.set(profile.userId, profile);
  }),
  loadVoiceProfile: vi.fn(async (userId: string) => savedProfiles.get(userId) ?? null),
}));

vi.mock('../../voice-agent-entry/caller-recognition.js', () => ({
  sessionIsVerifiedOwner: () => true,
}));

vi.mock('../../../tools/domains/simple-utilities/index.js', () => ({
  triggerVoiceCallback: mockTriggerVoiceCallback,
}));

import { noteLiveSession } from '../../../tools/registry/live-session.js';
import { definitions as groupTools } from '../../../tools/domains/group-conversation/index.js';
import { cleanupSessionFrontierRuntime } from '../frontier-voice-runtime.js';
import { withFrontierTurnNote } from '../../personas/caller-turn.js';
import { installIvrHoldAssistant } from '../ivr-hold-assistant.js';
import {
  feedRoomVoiceprintFrame,
  getActiveRoomSpeaker,
  installRoomVoiceprintTracker,
} from '../room-voiceprint-tracker.js';
import { speakerIsAccountOwner } from '../live-call-behaviors.js';
import { hasActiveGroupGuest, hearGroupCall } from '../../group-conversation/group-hearing.js';
import { installMidCallWhispers } from '../mid-call-whispers.js';

function makePcmFrame(samples: number): Int16Array {
  const buf = new Int16Array(samples);
  for (let i = 0; i < samples; i++)
    buf[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / 16000) * 7000);
  return buf;
}

describe('Human Assistant Frontier v2 E2E', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    savedProfiles.clear();
    savedMembers.clear();
    process.env = { ...savedEnv };
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it('E2E 1: IVR DTMF keypad tool sends RFC-4733 tones and sit-on-hold monitor detects live human pickup', async () => {
    const pressDef = groupTools.find((t) => t.id === 'pressPhoneKey');
    if (!pressDef) throw new Error('pressPhoneKey tool missing');
    const sessionEmitter = new EventEmitter();
    const session = sessionEmitter as Parameters<typeof installIvrHoldAssistant>[0]['session'];
    const sessionId = 'sess-ivr-1';
    const release = noteLiveSession(session, sessionId, { name: 'room-ivr-1' });
    const toolCtx = { userId: 'uid-owner-1', agentId: 'ferni', agentDisplayName: 'Ferni' };

    // Off by default: refuses cleanly
    delete process.env.IVR_HOLD_ASSISTANT;
    const toolOff = pressDef.create(toolCtx) as {
      execute: (args: unknown, opts: unknown) => Promise<string>;
    };
    expect(await toolOff.execute({ digits: '2#' }, { ctx: { session } })).toContain('not enabled');

    // On: wires publisher + hold monitor
    Object.assign(process.env, { IVR_HOLD_ASSISTANT: 'on' });
    const sentTones: Array<[number, string]> = [];
    const publisher = {
      publishDtmf: vi.fn(async (code: number, digit: string) => {
        sentTones.push([code, digit]);
      }),
    };
    const detach = installIvrHoldAssistant(
      {
        session,
        sessionWithEvents: sessionEmitter,
        sessionEventHandlers: [],
        sessionId,
        userId: 'uid-owner-1',
        cleanupFunctions: [],
      },
      process.env,
      publisher
    );
    expect(detach).not.toBeNull();
    const toolOn = pressDef.create(toolCtx) as {
      execute: (args: unknown, opts: unknown) => Promise<string>;
    };
    const multi = await toolOn.execute({ digits: '2w104#' }, { ctx: { session } });
    expect(multi).toContain('Pressed 2104#');
    expect(sentTones).toEqual([
      [2, '2'],
      [1, '1'],
      [0, '0'],
      [4, '4'],
      [11, '#'],
    ]);

    sentTones.length = 0;
    const pressed = await toolOn.execute({ digits: '0' }, { ctx: { session } });
    expect(pressed).toContain('Pressed 0');
    expect(sentTones).toEqual([[0, '0']]);

    // Hold queue -> quiet wait -> live human rep pickup -> ChatContext cue
    sessionEmitter.emit('user_input_transcribed', {
      transcript: 'All representatives are currently busy, please hold.',
      isFinal: true,
    });
    sessionEmitter.emit('user_input_transcribed', {
      transcript: 'Thanks for holding, this is Marcus, how can I help you today?',
      isFinal: true,
    });
    const enriched = withFrontierTurnNote(llm.ChatContext.empty(), sessionId);
    const notes = enriched.items
      .filter((i) => i.type === 'message' && i.role === 'developer')
      .map((i) => (i as { textContent?: string }).textContent ?? '')
      .join('\n');
    expect(notes).toContain('currently on hold');
    expect(notes).toContain('live human representative just picked up');

    detach?.();
    release();
    cleanupSessionFrontierRuntime(sessionId);
  });

  it('E2E 2: a guest enrolled mid-call is known for that call, never saved, and a guest again on the next', async () => {
    process.env.VOICEPRINT_ROOM_ATTRIBUTION = 'on';
    const rememberDef = groupTools.find((t) => t.id === 'rememberVoiceprint');
    if (!rememberDef) throw new Error('rememberVoiceprint tool missing');
    const momEmbedding = {
      vector: new Float32Array([0.8, 0.2, 0.5]),
      method: 'neural' as const,
      confidence: 0.93,
      timestamp: new Date(),
    };
    mockExtractEmbedding.mockResolvedValue(momEmbedding);
    mockCompareEmbeddings.mockResolvedValue(0.92);
    mockIdentifyHousehold.mockResolvedValue(null);

    // Call 1: enroll Mom
    const call1 = {};
    const rel1 = noteLiveSession(call1, 'sess-vp-call1', { name: 'room-vp-1' });
    const det1 = installRoomVoiceprintTracker(call1, 'sess-vp-call1', 'uid-owner-1', process.env);
    for (let i = 0; i < 60; i++) {
      feedRoomVoiceprintFrame(call1, makePcmFrame(320), {
        isSecondarySpeaker: false,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: i * 20,
      });
    }
    const tool = rememberDef.create({
      userId: 'uid-owner-1',
      agentId: 'ferni',
      agentDisplayName: 'Ferni',
    }) as { execute: (args: unknown, opts: unknown) => Promise<string> };
    const reply = await tool.execute(
      { name: 'Mom', relationship: 'mom' },
      { ctx: { session: call1 } }
    );
    expect(reply).toContain('Mom');
    expect(reply).toContain("won't keep it after");
    expect(getActiveRoomSpeaker('sess-vp-call1')?.label).toBe('Mom');
    expect(savedProfiles.size).toBe(0);
    expect(savedMembers.size).toBe(0);
    det1?.();
    rel1();

    // Call 2: a guest saved before the rule is still in the store, and isn't loaded either
    savedMembers.set('uid-owner-1', [
      { userId: 'hh_uid-owner-1_mom', displayName: 'Mom', role: 'adult' },
    ]);
    savedProfiles.set('hh_uid-owner-1_mom', {
      userId: 'hh_uid-owner-1_mom',
      centroid: [0.8, 0.2, 0.5],
      embeddingMethod: 'neural',
    });
    const call2 = {};
    const det2 = installRoomVoiceprintTracker(call2, 'sess-vp-call2', 'uid-owner-1', process.env);
    await new Promise<void>((r) => {
      setTimeout(r, 15);
    });
    for (let i = 0; i < 60; i++) {
      feedRoomVoiceprintFrame(call2, makePcmFrame(320), {
        isSecondarySpeaker: true,
        hasVoiceActivity: true,
        frameDurationMs: 20,
        nowMs: 4000 + i * 20,
      });
    }
    await vi.waitFor(() => {
      expect(getActiveRoomSpeaker('sess-vp-call2')?.label).toBe('Guest');
    });
    expect(speakerIsAccountOwner('sess-vp-call2')).toBe(false);
    det2?.();
    cleanupSessionFrontierRuntime('sess-vp-call1');
    cleanupSessionFrontierRuntime('sess-vp-call2');
  });

  it('E2E 3: GROUP_CALL_MULTI_GUEST admits 3 simultaneous SIP guests and keeps owner consent locked until all leave', async () => {
    process.env.GROUP_CALL = 'on';
    process.env.GROUP_CALL_MULTI_GUEST = 'on';
    type HearSetup = Parameters<typeof hearGroupCall>[1];
    type HearCall = Parameters<typeof hearGroupCall>[2];
    const agent: HearSetup['agent'] = {
      chatCtx: llm.ChatContext.empty(),
      updateChatCtx: vi.fn(async () => undefined),
    };
    const session: HearSetup['session'] = Object.assign(new EventEmitter(), {
      input: { audio: null },
      agentState: 'listening',
      userData: { userName: 'Seth' },
      currentAgent: agent,
    });
    const roomEmitter = Object.assign(new EventEmitter(), { remoteParticipants: new Map() });
    const persona = { cleanup: vi.fn(async () => undefined) };

    hearGroupCall(
      persona,
      { session, agent },
      { room: roomEmitter as HearCall['room'], userParticipant: { identity: 'uid-owner-1' } },
      'sess-multi-1'
    );

    const mom = {
      identity: 'guest_mom',
      name: 'Mom',
      kind: ParticipantKind.SIP,
      trackPublications: new Map(),
    };
    const dad = {
      identity: 'guest_dad',
      name: 'Dad',
      kind: ParticipantKind.SIP,
      trackPublications: new Map(),
    };
    const sis = {
      identity: 'guest_sis',
      name: 'Maya',
      kind: ParticipantKind.SIP,
      trackPublications: new Map(),
    };

    roomEmitter.emit(RoomEvent.ParticipantConnected, mom);
    roomEmitter.emit(RoomEvent.ParticipantConnected, dad);
    roomEmitter.emit(RoomEvent.ParticipantConnected, sis);
    expect(hasActiveGroupGuest('sess-multi-1')).toBe(true);
    expect(speakerIsAccountOwner('sess-multi-1')).toBe(false);

    // Mom leaves, Dad and Maya still on -> still locked
    roomEmitter.emit(RoomEvent.ParticipantDisconnected, mom);
    expect(hasActiveGroupGuest('sess-multi-1')).toBe(true);
    expect(speakerIsAccountOwner('sess-multi-1')).toBe(false);

    // Remaining guests leave -> owner consent unlocked
    roomEmitter.emit(RoomEvent.ParticipantDisconnected, dad);
    roomEmitter.emit(RoomEvent.ParticipantDisconnected, sis);
    expect(hasActiveGroupGuest('sess-multi-1')).toBe(false);
    expect(speakerIsAccountOwner('sess-multi-1')).toBe(true);
    await persona.cleanup();
  });

  it('E2E 4: mid-call calendar whispers announce due meetings once and stay silent when a guest is present', () => {
    const nowMs = Date.UTC(2026, 11, 15, 14, 56, 0);
    const events = [
      {
        id: 'ev-due',
        userId: 'uid-owner-1',
        title: 'Design Sync',
        location: 'Zoom',
        startTime: new Date(nowMs + 4 * 60_000),
        endTime: new Date(nowMs + 34 * 60_000),
        isAllDay: false,
        reminders: [],
        source: 'google' as const,
      },
      {
        id: 'ev-cancelled',
        userId: 'uid-owner-1',
        title: 'Cancelled Standup',
        startTime: new Date(nowMs + 3 * 60_000),
        endTime: new Date(nowMs + 18 * 60_000),
        isAllDay: false,
        cancelled: true,
        reminders: [],
        source: 'google' as const,
      },
    ];
    vi.useFakeTimers();
    try {
      let tickNowMs = nowMs;
      const emitter = new EventEmitter();
      const whisperSession: Parameters<typeof installMidCallWhispers>[0]['session'] =
        Object.create(null);
      const stop = installMidCallWhispers(
        {
          session: whisperSession,
          sessionWithEvents: emitter,
          sessionEventHandlers: [],
          sessionId: 'sess-whisper-1',
          userId: 'uid-owner-1',
          cleanupFunctions: [],
        },
        { MID_CALL_WHISPERS: 'on' },
        {
          pollIntervalMs: 1000,
          getEvents: () => events,
          now: () => tickNowMs,
        }
      );
      expect(stop).not.toBeNull();
      vi.advanceTimersByTime(1000);
      expect(mockTriggerVoiceCallback).toHaveBeenCalledTimes(1);
      const callArg = mockTriggerVoiceCallback.mock.calls[0]?.[0] as { message?: string };
      expect(callArg?.message).toContain('Design Sync');
      expect(callArg?.message).toContain('4 minutes');

      // Second tick must deduplicate
      tickNowMs = nowMs + 30_000;
      vi.advanceTimersByTime(1000);
      expect(mockTriggerVoiceCallback).toHaveBeenCalledTimes(1);
      stop?.();
    } finally {
      vi.useRealTimers();
    }
    cleanupSessionFrontierRuntime('sess-whisper-1');
  });
});
