/**
 * playMusic fails with a structured failure ({ success: false }), never words that could pass
 * for done. On main a playback error answered "I had trouble with ... Maybe try a different
 * song?" (or, with the audio down, "... For now, let's keep talking!"): plain text that the
 * success: false readers took for a success. These rows drive the real playMusic tool through
 * the ambient route; only ambient playback and the audio check are stubbed. Names are fictional.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Play = 'ok' | 'empty' | 'throw' | 'timeout' | 'audio-dies';
const s = vi.hoisted(() => ({ play: 'ok' as Play, audioUp: true }));
const QUERY = 'some rainy day folk';

vi.mock('@livekit/agents', async (importOriginal) => {
  const real = await importOriginal<typeof import('@livekit/agents')>();
  return { ...real, llm: { ...real.llm, tool: vi.fn((config: unknown) => config) } };
});
vi.mock('../../../../audio/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isMusicAvailable: () => ({ available: s.audioUp, reason: 'stub' }),
}));
vi.mock('../../../../services/identity/spotify-auth.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isSpotifyConfigured: () => false,
  getSpotifyAccessToken: async () => null,
}));
vi.mock('../ambient-play.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ambient-play.js')>()),
  noteMusicRequest: vi.fn(),
  playAmbientMusic: vi.fn(async () => {
    if (s.play === 'throw') throw new Error('stream closed');
    if (s.play === 'timeout') throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
    if (s.play === 'audio-dies') {
      s.audioUp = false;
      throw new Error('audio track ended');
    }
    return s.play === 'empty' ? '' : 'Here\'s "Cedar Porch" by The Quiet Ferns.';
  }),
}));

import { createMusicTools } from '../music.js';

async function playMusic(): Promise<unknown> {
  const t = createMusicTools().playMusic as unknown as {
    execute: (args: { query: string }) => Promise<unknown>;
  };
  return t.execute({ query: QUERY });
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      throw new Error(`live call refused: ${url}`);
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  s.play = 'ok';
  s.audioUp = true;
});

describe('playMusic: a failed play is a structured failure', () => {
  it.each(['throw', 'timeout'] as const)('a play that fails (%s) is not playing', async (play) => {
    s.play = play;

    expect(await playMusic()).toMatchObject({
      success: false,
      error: `Couldn't play "${QUERY}", so nothing is playing.`,
      code: 'NOT_PLAYED',
    });
  });

  it('a play that fails because the audio went down says music is down this session', async () => {
    s.play = 'audio-dies';

    expect(await playMusic()).toMatchObject({
      success: false,
      error: `Music is down this session; "${QUERY}" isn't playing.`,
      code: 'NO_MUSIC',
    });
  });

  it('a play that comes back empty is a failure, not an empty answer', async () => {
    s.play = 'empty';

    expect(await playMusic()).toMatchObject({ success: false, code: 'EMPTY' });
  });

  it('a play that works is unchanged: the player says what is on', async () => {
    expect(await playMusic()).toBe('Here\'s "Cedar Porch" by The Quiet Ferns.');
  });
});
