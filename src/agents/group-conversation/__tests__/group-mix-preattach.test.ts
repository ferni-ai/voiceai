import { EventEmitter } from 'node:events';
import { setImmediate as nextTick } from 'node:timers/promises';
import { ParticipantKind, RoomEvent, TrackKind } from '@livekit/rtc-node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const opened = vi.hoisted(() => [] as Array<{ track: unknown; options: unknown }>);

vi.mock('@livekit/rtc-node', async (importOriginal) => {
  const real = await importOriginal<typeof import('@livekit/rtc-node')>();
  const { ReadableStream: WebStream } = await import('node:stream/web');
  class FakeAudioStream extends WebStream<unknown> {
    constructor(track: unknown, options: unknown) {
      super({});
      opened.push({ track, options });
    }
  }
  return { ...real, AudioStream: FakeAudioStream };
});

vi.mock('../../multi-agent/room-input-options.js', () => ({
  roomInputOptions: async (participant: { identity?: string }) => ({
    inputOptions: {
      noiseCancellation: { moduleId: `nc-${participant?.identity ?? 'unknown'}`, options: {} },
    },
  }),
}));

const { preattachGroupMix } = await import('../group-mix-preattach.js');
const { hearGroupCall, hasActiveGroupGuest } = await import('../group-hearing.js');
const { RoomMixInput } = await import('../room-mix-input.js');

interface FakeTrack {
  kind: TrackKind;
  id: string;
}

function makeParticipant(identity: string, name: string, track?: FakeTrack) {
  const trackPublications = new Map<string, { track?: FakeTrack }>();
  if (track) trackPublications.set(`pub-${identity}`, { track });
  return {
    identity,
    name,
    kind: ParticipantKind.STANDARD,
    attributes: {},
    trackPublications,
  };
}

describe('preattachGroupMix — single-assignment LiveKit DeferredReadableStream safety', () => {
  const savedGroupCall = process.env.GROUP_CALL;

  beforeEach(() => {
    opened.length = 0;
  });

  afterEach(() => {
    if (savedGroupCall === undefined) delete process.env.GROUP_CALL;
    else process.env.GROUP_CALL = savedGroupCall;
  });

  it('is a no-op when GROUP_CALL is off', () => {
    process.env.GROUP_CALL = 'off';
    const room = Object.assign(new EventEmitter(), { remoteParticipants: new Map() });
    const owner = makeParticipant('owner-1', 'Sam', { kind: TrackKind.KIND_AUDIO, id: 't-owner' });
    const agent = {
      chatCtx: { copy: () => ({ items: [], addMessage: vi.fn() }) },
      updateChatCtx: vi.fn(async () => undefined),
    };
    const session = Object.assign(new EventEmitter(), {
      input: { audio: null as unknown },
      userData: { userName: 'Sam' },
      currentAgent: agent,
    });

    preattachGroupMix(session, room, owner, 'sess-off');
    expect(session.input.audio).toBeNull();
  });

  it('binds RoomMixInput once before session.start() and never reassigns audio when a guest joins mid-call', async () => {
    process.env.GROUP_CALL = 'on';
    const ownerTrack: FakeTrack = { kind: TrackKind.KIND_AUDIO, id: 't-owner' };
    const guestTrack: FakeTrack = { kind: TrackKind.KIND_AUDIO, id: 't-mom' };
    const owner = makeParticipant('owner-1', 'Sam', ownerTrack);
    const guest = makeParticipant('guest_mom', 'Mom', guestTrack);
    const remoteParticipants = new Map([[owner.identity, owner]]);
    const room = Object.assign(new EventEmitter(), { remoteParticipants });

    let audioSlot: unknown = null;
    let audioAssignments = 0;
    let sessionStarted = false;
    const input = {
      get audio(): unknown {
        return audioSlot;
      },
      set audio(val: unknown) {
        if (sessionStarted) {
          throw new Error('Stream source already set');
        }
        audioAssignments += 1;
        audioSlot = val;
      },
    };
    const agent = {
      chatCtx: { copy: () => ({ items: [], addMessage: vi.fn() }) },
      updateChatCtx: vi.fn(async () => undefined),
    };
    const session = Object.assign(new EventEmitter(), {
      input,
      userData: { userName: 'Sam' },
      currentAgent: agent,
    });
    const persona = { cleanup: vi.fn(async () => undefined) };

    // 1. Pre-attach BEFORE session.start()
    preattachGroupMix(session, room, owner, 'sess-preattach');
    expect(audioAssignments).toBe(1);
    expect(session.input.audio).toBeInstanceOf(RoomMixInput);
    await nextTick();
    expect(opened.map((o) => o.track)).toEqual([ownerTrack]);

    // 2. Simulate session.start() locking LiveKit's DeferredReadableStream
    sessionStarted = true;

    // 3. Attach full group hearing after session.start()
    hearGroupCall(persona, { session, agent }, { room, userParticipant: owner }, 'sess-preattach');
    expect(hasActiveGroupGuest('sess-preattach')).toBe(false);

    // 4. Guest joins mid-call: MUST reuse pre-attached RoomMixInput with zero reassignment
    remoteParticipants.set(guest.identity, guest);
    expect(() => room.emit(RoomEvent.ParticipantConnected, guest)).not.toThrow();
    await nextTick();

    expect(audioAssignments).toBe(1);
    expect(hasActiveGroupGuest('sess-preattach')).toBe(true);
    expect(opened.map((o) => o.track)).toEqual([ownerTrack, guestTrack]);

    await persona.cleanup();
    expect(hasActiveGroupGuest('sess-preattach')).toBe(false);
  });
});
