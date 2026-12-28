/**
 * #4843: after the call's farewell, the music queue must not start the next track.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@livekit/agents', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@livekit/agents')>();
  return {
    ...actual,
    voice: {
      ...actual.voice,
      // A function, not an arrow: the player constructs it with `new`.
      BackgroundAudioPlayer: vi.fn(function () {
        return {
          start: vi.fn().mockResolvedValue(undefined),
          play: vi.fn(),
          stop: vi.fn().mockResolvedValue(undefined),
          close: vi.fn().mockResolvedValue(undefined),
        };
      }),
    },
  };
});

import { clearFarewell, markFarewell } from '../call-farewell.js';
import { endMusicAtFarewell, type MusicPlayerLookup } from '../music-at-goodbye.js';

type GoodbyeMusicPlayer = NonNullable<ReturnType<MusicPlayerLookup>>;
import { getMusicPlayer, resetMusicPlayer, type MusicTrack } from '../../../audio/music-player.js';

const SESSION = 'call-music-goodbye';
const track = (n: number): MusicTrack => ({
  name: `Invented Song ${n}`,
  artist: 'Made-up Band',
  previewUrl: `https://example.test/song-${n}.mp3`,
});

/** A queue of three, with the player's own track-ended step and a spy on playback. */
function queuedPlayer(owner: string = SESSION) {
  const player = getMusicPlayer();
  player['sessionId'] = owner;
  for (const n of [1, 2, 3]) player.addToQueue(track(n));
  const play = vi.spyOn(player, 'playFromUrl').mockResolvedValue(true);
  const trackEnds = (): void => player['onTrackEnded']();
  return { player, play, trackEnds };
}

describe('music after the goodbye (MUSIC_ENDS_AT_GOODBYE)', () => {
  beforeEach(async () => {
    clearFarewell(SESSION);
    await resetMusicPlayer();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    clearFarewell(SESSION);
  });

  it('on: the farewell drops the queue, so the track ending starts nothing', () => {
    vi.stubEnv('MUSIC_ENDS_AT_GOODBYE', 'on');
    const { player, play, trackEnds } = queuedPlayer();
    markFarewell(SESSION, 'goodbyes');
    trackEnds();
    expect(play).not.toHaveBeenCalled();
    expect(player.getState().queue).toHaveLength(0);
  });

  it('off: the queue plays its next track after the goodbye, as before', () => {
    vi.stubEnv('MUSIC_ENDS_AT_GOODBYE', 'off');
    const { play, trackEnds } = queuedPlayer();
    markFarewell(SESSION, 'goodbyes');
    trackEnds();
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0]?.[1]?.name).toBe('Invented Song 1');
  });

  it("on: another call's player keeps its queue", () => {
    vi.stubEnv('MUSIC_ENDS_AT_GOODBYE', 'on');
    const { player } = queuedPlayer('a-newer-call');
    markFarewell(SESSION, 'goodbyes');
    expect(player.getState().queue).toHaveLength(3);
  });
});

describe('endMusicAtFarewell', () => {
  const ON = { MUSIC_ENDS_AT_GOODBYE: 'on' };
  const stub = (over: Partial<GoodbyeMusicPlayer> = {}): GoodbyeMusicPlayer => ({
    getSessionId: () => SESSION,
    clearQueue: vi.fn(() => 2),
    isPlaying: () => true,
    duck: vi.fn(),
    ...over,
  });

  it('ducks the playing track and reports the dropped count', () => {
    const p = stub();
    expect(endMusicAtFarewell(SESSION, ON, () => p)).toBe(2);
    expect(p.duck).toHaveBeenCalledTimes(1);
  });

  it('does not duck when nothing is playing', () => {
    const p = stub({ isPlaying: () => false });
    endMusicAtFarewell(SESSION, ON, () => p);
    expect(p.duck).not.toHaveBeenCalled();
  });

  it('touches nothing with the flag off or no player', () => {
    const p = stub();
    expect(endMusicAtFarewell(SESSION, {}, () => p)).toBe(0);
    expect(p.clearQueue).not.toHaveBeenCalled();
    expect(endMusicAtFarewell(SESSION, ON, () => null)).toBe(0);
  });

  it('a failing lookup is logged, not thrown', () => {
    const boom = (): GoodbyeMusicPlayer => {
      throw new Error('player gone');
    };
    expect(endMusicAtFarewell(SESSION, ON, boom)).toBe(0);
  });
});
