/**
 * Memory chime (sound director + memoryChime switch, both off by default):
 * when Ferni keeps a memory, a quiet note plays at the next quiet moment, or
 * not at all. It is one of the call's four earcons (decision D5), 20 s from
 * any other, never over speech, and never the last one: that stays for the
 * goodbye.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpeechRoom } from '../../../src/services/sound-director.js';

/** What the caller hears, in order. */
const heard = vi.hoisted(() => [] as string[]);
vi.mock('../../../src/services/earcon-player.js', () => ({
  installEarconUnlock: () => {},
  playEarcon: async (earcon: string) => {
    heard.push(earcon);
  },
  playMemoryChime: async () => {
    heard.push('memory-chime');
  },
}));

type Director = typeof import('../../../src/services/sound-director.js');

const S = 1000;
const room: { agent: string; user: boolean; gone: boolean } = {
  agent: 'listening',
  user: false,
  gone: false,
};
const fakeRoom = (): SpeechRoom | null =>
  room.gone
    ? null
    : {
        localParticipant: { isSpeaking: room.user },
        remoteParticipants: new Map([['agent', { attributes: { 'lk.agent.state': room.agent } }]]),
      };

let connectionListener: (state: string) => void = () => {};

async function freshDirector(): Promise<Director> {
  vi.resetModules();
  const director = await import('../../../src/services/sound-director.js');
  director.installSoundDirector({
    getRoom: fakeRoom,
    onConnectionState: (callback) => {
      connectionListener = callback;
    },
  });
  connectionListener('connecting');
  return director;
}

/** Ask for the chime and let the clock run until it resolves. */
async function chime(director: Director, runMs = S): Promise<boolean> {
  const result = director.requestMemoryChime();
  await vi.advanceTimersByTimeAsync(runMs);
  return result;
}

const both = () => {
  localStorage.setItem('ferni:sound-director', 'on');
  localStorage.setItem('ferni:memory-chime', 'on');
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  heard.length = 0;
  room.agent = 'listening';
  room.user = false;
  room.gone = false;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('memory chime, switches off', () => {
  it('plays nothing with both switches off', async () => {
    const director = await freshDirector();
    expect(await chime(director)).toBe(false);
    expect(heard).toEqual([]);
  });

  it('plays nothing with only the sound director on', async () => {
    localStorage.setItem('ferni:sound-director', 'on');
    const director = await freshDirector();
    expect(await chime(director)).toBe(false);
    expect(heard).toEqual([]);
  });

  it('plays nothing with only the memory chime on', async () => {
    localStorage.setItem('ferni:memory-chime', 'on');
    const director = await freshDirector();
    expect(await chime(director)).toBe(false);
    expect(heard).toEqual([]);
  });
});

describe('memory chime, switches on', () => {
  it('turns on for a build with both build values', async () => {
    vi.stubEnv('VITE_SOUND_DIRECTOR', 'true');
    vi.stubEnv('VITE_MEMORY_CHIME', 'true');
    const director = await freshDirector();
    expect(await chime(director)).toBe(true);
    expect(heard).toEqual(['memory-chime']);
  });

  it('waits for Ferni to finish, then for the room to stay quiet, before it plays', async () => {
    both();
    const director = await freshDirector();
    room.agent = 'speaking';
    const result = director.requestMemoryChime();
    await vi.advanceTimersByTimeAsync(3 * S);
    expect(heard).toEqual([]); // still speaking
    room.agent = 'listening';
    await vi.advanceTimersByTimeAsync(director.MEMORY_CHIME_QUIET_MS - 300);
    expect(heard).toEqual([]); // a breath is not a quiet moment
    await vi.advanceTimersByTimeAsync(800); // the poll runs every 250 ms
    expect(heard).toEqual(['memory-chime']);
    expect(await result).toBe(true);
  });

  it('restarts the quiet wait when someone speaks again', async () => {
    both();
    const director = await freshDirector();
    const result = director.requestMemoryChime();
    await vi.advanceTimersByTimeAsync(250);
    room.user = true;
    await vi.advanceTimersByTimeAsync(2 * S);
    expect(heard).toEqual([]);
    room.user = false;
    await vi.advanceTimersByTimeAsync(director.MEMORY_CHIME_QUIET_MS + 250);
    expect(await result).toBe(true);
  });

  it('is dropped when no quiet moment comes within the wait', async () => {
    both();
    const director = await freshDirector();
    room.agent = 'speaking';
    expect(await chime(director, director.MEMORY_CHIME_WAIT_MS + S)).toBe(false);
    room.agent = 'listening';
    await vi.advanceTimersByTimeAsync(5 * S);
    expect(heard).toEqual([]);
  });

  it('plays at most twice a call, 20 s from any earcon, and again in the next call', async () => {
    both();
    const director = await freshDirector();
    expect(await chime(director)).toBe(true);
    vi.setSystemTime(Date.now() + 10 * S);
    expect(await chime(director)).toBe(false); // too soon
    vi.setSystemTime(Date.now() + director.MIN_EARCON_GAP_MS);
    expect(await chime(director)).toBe(true);
    vi.setSystemTime(Date.now() + director.MIN_EARCON_GAP_MS);
    expect(await chime(director)).toBe(false); // out of chimes for this call
    expect(heard).toEqual(['memory-chime', 'memory-chime']);
    connectionListener('connecting'); // a new call
    vi.setSystemTime(Date.now() + director.MIN_EARCON_GAP_MS);
    expect(await chime(director)).toBe(true);
  });

  it('counts against the four earcons and leaves the last one for the goodbye', async () => {
    both();
    const director = await freshDirector();
    const later = () => vi.setSystemTime(Date.now() + director.MIN_EARCON_GAP_MS);
    expect(director.soundGate('ui', 'enter', 'arrival')).toBe(false);
    expect(await chime(director)).toBe(false); // within 20 s of the arrival
    later();
    expect(await chime(director)).toBe(true);
    later();
    expect(director.soundGate('effects', 'handoff-to-jack', 'handoff')).toBe(false);
    expect(await chime(director)).toBe(false); // within 20 s of the handoff
    later();
    // Three earcons played: the fourth is the goodbye's.
    expect(await chime(director)).toBe(false);
    later();
    expect(director.soundGate('ui', 'goodbye', 'goodbye')).toBe(false);
    expect(heard).toEqual(['arrival', 'memory-chime', 'handoff', 'goodbye']);
  });

  it('is dropped when the call ends while it waits', async () => {
    both();
    const director = await freshDirector();
    room.agent = 'speaking';
    const result = director.requestMemoryChime();
    await vi.advanceTimersByTimeAsync(S);
    room.gone = true; // the call is torn down: no room to read
    await vi.advanceTimersByTimeAsync(5 * S);
    expect(await result).toBe(false);
    expect(heard).toEqual([]);
  });

  it('never plays during a crisis hold, whether it began before or while the chime waited', async () => {
    both();
    let director = await freshDirector();
    let hold = await import('../../../src/ui/face/crisis-face-hold.js');
    hold.holdCrisisFace();
    expect(await chime(director)).toBe(false);

    director = await freshDirector();
    hold = await import('../../../src/ui/face/crisis-face-hold.js');
    room.agent = 'speaking';
    const waiting = director.requestMemoryChime();
    await vi.advanceTimersByTimeAsync(S);
    hold.holdCrisisFace(); // the hold starts while the chime waits
    room.agent = 'listening';
    await vi.advanceTimersByTimeAsync(2 * S);
    expect(await waiting).toBe(false);
    expect(heard).toEqual([]);

    hold.releaseCrisisFace(); // the call ended: the next call may chime again
    expect(await chime(director)).toBe(true);
    expect(heard).toEqual(['memory-chime']);
  });

  it('plays nothing after the goodbye, after a drop, or with Sound off', async () => {
    both();
    let director = await freshDirector();
    director.soundGate('ui', 'goodbye', 'goodbye');
    vi.setSystemTime(Date.now() + 30 * S);
    expect(await chime(director)).toBe(false);

    director = await freshDirector();
    director.noteCallDropped();
    expect(await chime(director)).toBe(false);

    director = await freshDirector();
    localStorage.setItem('ferni:sound', 'off');
    expect(await chime(director)).toBe(false);
    expect(heard).toEqual(['goodbye']);
  });
});
