/**
 * Speaker check: when the agent asks "Someone new?" and what an answer changes.
 * The web half of the contract is apps/web/tests/contracts/speaker-check.contract.test.ts.
 */

import { EventEmitter } from 'node:events';
import type { Room } from '@livekit/rtc-node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endHouseholdSession, getActiveSession } from '../../../services/voice/voice-household.js';
import {
  getSpeakerChangeDetector,
  removeSpeakerChangeDetector,
} from '../../../services/voice/voice-speaker-change.js';
import {
  cleanupSpeakerCheckSession,
  createSpeakerCheckGate,
  GUEST_SPEAKER_ID,
  listenForSpeakerCheckReplies,
  parseSpeakerCheckReply,
  PRIMARY_SPEAKER_ID,
  SPEAKER_CHECK_MIN_INTERVAL_MS,
  SPEAKER_CHECK_QUIET_START_MS,
} from '../speaker-check.js';
import { setupSpeakerChangeDetection } from '../user-identification-handler.js';
import { resampleTo16k } from '../speaker-change-feed.js';

const SESSION = 'session-speaker-check-unit';

afterEach(() => {
  removeSpeakerChangeDetector(SESSION);
  endHouseholdSession(SESSION);
});

describe('createSpeakerCheckGate', () => {
  const START = 1_000_000;

  it('never asks in the first 30 s of a call', () => {
    const gate = createSpeakerCheckGate(START, 0.6);
    expect(gate.shouldAsk(0.9, START + SPEAKER_CHECK_QUIET_START_MS - 1)).toBe(false);
    expect(gate.shouldAsk(0.9, START + SPEAKER_CHECK_QUIET_START_MS)).toBe(true);
  });

  it('asks only when confidence is above the threshold', () => {
    const gate = createSpeakerCheckGate(START, 0.6);
    const later = START + SPEAKER_CHECK_QUIET_START_MS;
    expect(gate.shouldAsk(0.6, later)).toBe(false);
    expect(gate.shouldAsk(0.61, later)).toBe(true);
  });

  it('asks at most once per 10 minutes', () => {
    const gate = createSpeakerCheckGate(START, 0.6);
    const first = START + SPEAKER_CHECK_QUIET_START_MS;
    expect(gate.shouldAsk(0.9, first)).toBe(true);
    expect(gate.shouldAsk(0.9, first + SPEAKER_CHECK_MIN_INTERVAL_MS - 1)).toBe(false);
    expect(gate.shouldAsk(0.9, first + SPEAKER_CHECK_MIN_INTERVAL_MS)).toBe(true);
  });

  it('a change it declined does not start the 10-minute wait', () => {
    const gate = createSpeakerCheckGate(START, 0.6);
    const later = START + SPEAKER_CHECK_QUIET_START_MS;
    expect(gate.shouldAsk(0.3, later)).toBe(false);
    expect(gate.shouldAsk(0.9, later + 1)).toBe(true);
  });

  it('suppressForCall silences all future prompts for the rest of the call', () => {
    const gate = createSpeakerCheckGate(START, 0.6);
    const first = START + SPEAKER_CHECK_QUIET_START_MS;
    expect(gate.shouldAsk(0.9, first)).toBe(true);
    gate.suppressForCall();
    expect(gate.shouldAsk(0.99, first + SPEAKER_CHECK_MIN_INTERVAL_MS * 10)).toBe(false);
  });
});

describe('parseSpeakerCheckReply', () => {
  it('reads the two answers and nothing else', () => {
    expect(parseSpeakerCheckReply({ type: 'speaker_check_reply', answer: 'still_me' })).toBe(
      'still_me'
    );
    expect(parseSpeakerCheckReply({ type: 'speaker_check_reply', answer: 'someone_new' })).toBe(
      'someone_new'
    );
    expect(parseSpeakerCheckReply({ type: 'speaker_check_reply', answer: 'admin' })).toBeNull();
    expect(parseSpeakerCheckReply({ type: 'user_feedback', answer: 'still_me' })).toBeNull();
    expect(parseSpeakerCheckReply(null)).toBeNull();
  });
});

describe('listenForSpeakerCheckReplies', () => {
  function roomDouble(): EventEmitter & Room {
    const room = new EventEmitter() as EventEmitter & { localParticipant: { identity: string } };
    room.localParticipant = { identity: 'agent' };
    return room as unknown as EventEmitter & Room;
  }
  const bytes = (message: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(message));

  it('tags an anonymous caller who says "still me" as the primary speaker', async () => {
    const room = roomDouble();
    listenForSpeakerCheckReplies(room, SESSION, undefined);

    room.emit('dataReceived', bytes({ type: 'speaker_check_reply', answer: 'still_me' }), {
      identity: 'user',
    });

    await expect
      .poll(() => getSpeakerChangeDetector(SESSION).getState().currentSpeakerId)
      .toBe(PRIMARY_SPEAKER_ID);
    expect(getActiveSession(SESSION)?.currentUserId).toBe(PRIMARY_SPEAKER_ID);
  });

  it("ignores the agent's own messages, non-JSON payloads, and after unsubscribe", async () => {
    const room = roomDouble();
    getSpeakerChangeDetector(SESSION).setCurrentSpeaker('user-1');
    const stop = listenForSpeakerCheckReplies(room, SESSION, 'user-1');
    const reply = bytes({ type: 'speaker_check_reply', answer: 'someone_new' });

    room.emit('dataReceived', reply, { identity: 'agent' });
    room.emit('dataReceived', new TextEncoder().encode('not json'), { identity: 'user' });
    room.emit('dataReceived', reply); // no participant
    stop();
    room.emit('dataReceived', reply, { identity: 'user' });
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });

    expect(getSpeakerChangeDetector(SESSION).getState().currentSpeakerId).toBe('user-1');
    expect(getActiveSession(SESSION)).toBeNull();
  });

  it('a guest reply after the ignored ones still lands (the listener is live)', async () => {
    const room = roomDouble();
    listenForSpeakerCheckReplies(room, SESSION, 'user-1');

    room.emit('dataReceived', bytes({ type: 'speaker_check_reply', answer: 'someone_new' }), {
      identity: 'user',
    });

    await expect.poll(() => getActiveSession(SESSION)?.currentUserId).toBe(GUEST_SPEAKER_ID);
  });
});

describe('SPEAKER_CHANGE_PROMPT flag gate and session teardown', () => {
  const prevFlag = process.env.SPEAKER_CHANGE_PROMPT;

  afterEach(() => {
    cleanupSpeakerCheckSession(SESSION);
    if (prevFlag === undefined) delete process.env.SPEAKER_CHANGE_PROMPT;
    else process.env.SPEAKER_CHANGE_PROMPT = prevFlag;
    vi.restoreAllMocks();
  });

  function roomWithPublish(): { room: EventEmitter & Room; publishData: ReturnType<typeof vi.fn> } {
    const publishData = vi.fn().mockResolvedValue(undefined);
    const room = new EventEmitter() as EventEmitter & {
      localParticipant: { identity: string; publishData: typeof publishData };
    };
    room.localParticipant = { identity: 'agent', publishData };
    return { room: room as unknown as EventEmitter & Room, publishData };
  }

  it('suppresses speaker_changed prompt when SPEAKER_CHANGE_PROMPT is unset (default off)', () => {
    delete process.env.SPEAKER_CHANGE_PROMPT;
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const { room, publishData } = roomWithPublish();

    setupSpeakerChangeDetection(SESSION, 'user-1', room);
    now += SPEAKER_CHECK_QUIET_START_MS + 1000;
    getSpeakerChangeDetector(SESSION).emit('speaker_changed', {
      previousSpeakerId: 'user-1',
      currentSpeakerId: 'unknown',
      confidence: 0.99,
      isNewSpeaker: true,
    });

    expect(publishData).not.toHaveBeenCalled();
  });

  it('publishes speaker_changed prompt when SPEAKER_CHANGE_PROMPT=on and stops after cleanupSpeakerCheckSession', () => {
    process.env.SPEAKER_CHANGE_PROMPT = 'on';
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const { room, publishData } = roomWithPublish();

    setupSpeakerChangeDetection(SESSION, 'user-1', room);
    const detector = getSpeakerChangeDetector(SESSION);
    now += SPEAKER_CHECK_QUIET_START_MS + 1000;
    detector.emit('speaker_changed', {
      previousSpeakerId: 'user-1',
      currentSpeakerId: 'unknown',
      confidence: 0.99,
      isNewSpeaker: true,
    });
    expect(publishData).toHaveBeenCalledTimes(1);

    cleanupSpeakerCheckSession(SESSION);
    now += SPEAKER_CHECK_MIN_INTERVAL_MS + 1000;
    detector.emit('speaker_changed', {
      previousSpeakerId: 'user-1',
      currentSpeakerId: 'unknown-2',
      confidence: 0.99,
      isNewSpeaker: true,
    });
    expect(publishData).toHaveBeenCalledTimes(1);
    expect(getSpeakerChangeDetector(SESSION)).not.toBe(detector);
  });

  it('automatically tears down speaker-check session when room disconnects', () => {
    process.env.SPEAKER_CHANGE_PROMPT = 'on';
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const { room, publishData } = roomWithPublish();

    setupSpeakerChangeDetection(SESSION, 'user-1', room);
    const detector = getSpeakerChangeDetector(SESSION);
    room.emit('disconnected');

    now += SPEAKER_CHECK_QUIET_START_MS + 1000;
    detector.emit('speaker_changed', {
      previousSpeakerId: 'user-1',
      currentSpeakerId: 'unknown',
      confidence: 0.99,
      isNewSpeaker: true,
    });
    expect(publishData).not.toHaveBeenCalled();
    expect(getSpeakerChangeDetector(SESSION)).not.toBe(detector);
  });
});

describe('resampleTo16k', () => {
  it('passes through 16 kHz audio untouched', () => {
    const input = new Float32Array([0.1, 0.2, 0.3, 0.4]);
    expect(resampleTo16k(input, 16000)).toBe(input);
  });

  it('downsamples 24 kHz and 48 kHz frames cleanly to 16 kHz', () => {
    const ramp24 = Float32Array.from({ length: 480 }, (_, i) => i / 480);
    const out24 = resampleTo16k(ramp24, 24000);
    expect(out24.length).toBe(320);
    expect(out24[0]).toBeCloseTo(0, 5);
    expect(out24[160]).toBeCloseTo(0.5, 2);

    const ramp48 = Float32Array.from({ length: 960 }, (_, i) => i / 960);
    const out48 = resampleTo16k(ramp48, 48000);
    expect(out48.length).toBe(320);
    expect(out48[0]).toBeCloseTo(0, 5);
    expect(out48[160]).toBeCloseTo(0.5, 2);
  });
});
