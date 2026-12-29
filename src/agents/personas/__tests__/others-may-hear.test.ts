import { afterEach, describe, expect, it } from 'vitest';
import {
  forgetCall,
  noteOtherVoice,
  noteSpeakerAnswer,
  othersMayHearNote,
} from '../others-may-hear.js';
import { forgetRoom, roomGuestsNote } from '../room-guests.js';

const ON = { OTHERS_MAY_HEAR: 'on' };
const session = (sessionId: string) => ({
  userData: { userName: 'Sam', services: { sessionId } },
});
const T0 = 1_000_000;
const VOICE_WINDOW_MS = 10 * 60_000;
const NOTE_START = '[Someone else may be able to hear this call.';
const IDS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8'];

afterEach(() => {
  IDS.forEach(forgetCall);
  IDS.forEach(forgetRoom);
});

describe('what the caller says about who can hear', () => {
  const note = (id: string, words: string, now = T0): string =>
    othersMayHearNote(session(id), words, { env: ON, now });

  it.each([
    "Hang on, you're on speaker.",
    "I've got you on speakerphone right now.",
    "We're in the car with my sister.",
    'Just so you know, the kids are listening.',
    'My mom can hear you.',
    'Say hi, everyone can hear you.',
    "I'm not alone right now.",
  ])('hears others in %j', (words) => {
    expect(note('h8', words)).toContain(NOTE_START);
  });

  it.each([
    "Okay, it's just me now.",
    "I'm alone now, we can talk.",
    "You're off speaker.",
    'They left, so go ahead.',
  ])('hears the caller alone again in %j', (words) => {
    note('h8', "You're on speaker.");
    expect(note('h8', words, T0 + 1)).toBe('');
  });

  it.each([
    'I love speaking with you.',
    'The speakers in my car are broken.',
    'My kids are great.',
    "I'm in the car.",
    'Can you hear me okay?',
    'Loudspeaker announcements at the gate are awful.',
  ])('reads nothing in %j', (words) => {
    expect(note('h8', words)).toBe('');
  });
});

describe('othersMayHearNote', () => {
  it('is empty with the flag off, whatever the call', () => {
    const s = session('h1');
    noteOtherVoice('h1', 0.9, 0.5, T0);
    expect(othersMayHearNote(s, "You're on speaker.", { env: {}, now: T0 })).toBe('');
  });

  it('is empty on an ordinary call', () => {
    expect(othersMayHearNote(session('h2'), 'How was your day?', { env: ON, now: T0 })).toBe('');
  });

  it('holds from the turn they say others can hear until they say they are alone', () => {
    const s = session('h3');
    expect(othersMayHearNote(s, "Heads up, you're on speaker.", { env: ON, now: T0 })).toContain(
      NOTE_START
    );
    expect(othersMayHearNote(s, 'Anyway, what should I cook?', { env: ON, now: T0 + 1 })).toContain(
      NOTE_START
    );
    expect(othersMayHearNote(s, "Okay, it's just me now.", { env: ON, now: T0 + 2 })).toBe('');
    expect(othersMayHearNote(s, 'So, about work.', { env: ON, now: T0 + 3 })).toBe('');
  });

  it('holds for a while after another voice, above the detector threshold only', () => {
    const s = session('h4');
    noteOtherVoice('h4', 0.4, 0.5, T0); // below threshold: not counted
    expect(othersMayHearNote(s, 'Hi.', { env: ON, now: T0 })).toBe('');
    noteOtherVoice('h4', 0.8, 0.5, T0);
    expect(othersMayHearNote(s, 'Hi.', { env: ON, now: T0 + VOICE_WINDOW_MS - 1 })).toContain(
      NOTE_START
    );
    expect(othersMayHearNote(s, 'Hi.', { env: ON, now: T0 + VOICE_WINDOW_MS })).toBe('');
  });

  it('follows the "Someone new?" answer', () => {
    const s = session('h5');
    noteSpeakerAnswer('h5', 'someone_new', T0);
    expect(othersMayHearNote(s, 'Hello?', { env: ON, now: T0 })).toContain(NOTE_START);
    noteSpeakerAnswer('h5', 'still_me', T0 + 1);
    expect(othersMayHearNote(s, 'Hello?', { env: ON, now: T0 + 1 })).toBe('');
  });

  it('holds while room-guests has someone in the room', () => {
    const s = session('h6');
    const env = { ...ON, ROOM_GUESTS: 'on' };
    roomGuestsNote(s, "I'm with my friend Owen.", env);
    expect(othersMayHearNote(s, "I'm with my friend Owen.", { env, now: T0 })).toContain(
      NOTE_START
    );
    roomGuestsNote(s, 'Owen went home.', env);
    expect(othersMayHearNote(s, 'Owen went home.', { env, now: T0 + 1 })).toBe('');
  });

  it('gives no note on a crisis turn, and the state survives it', () => {
    const s = session('h7');
    expect(othersMayHearNote(s, "You're on speaker.", { env: ON, now: T0, careful: true })).toBe(
      ''
    );
    expect(othersMayHearNote(s, 'Okay.', { env: ON, now: T0 + 1 })).toContain(NOTE_START);
  });

  it('is speakable: no em dash or ellipsis, and names no reason aloud', () => {
    const text = othersMayHearNote(session('h1'), "You're on speaker.", { env: ON, now: T0 });
    expect(text).toContain(NOTE_START);
    expect(text).not.toMatch(/\u2014|\u2026|\.\.\./);
    expect(text).toContain('never say why');
  });
});

describe('roomNotes (the turn reminder entry)', () => {
  it('carries the room note, then this one, and drops only this one on a crisis turn', async () => {
    const { roomNotes } = await import('../turn-notes-guarded.js');
    const env = { ...ON, ROOM_GUESTS: 'on' };
    const both = roomNotes(session('h2'), "I'm with my friend Owen.", env, false, false);
    expect(both).toContain('Owen is in the room');
    expect(both.indexOf('Owen is in the room')).toBeLessThan(both.indexOf(NOTE_START));
    const crisis = roomNotes(session('h2'), 'Okay.', env, false, true);
    expect(crisis).toContain('Owen is in the room');
    expect(crisis).not.toContain(NOTE_START);
  });
});
