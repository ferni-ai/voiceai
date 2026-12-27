/**
 * getAmbientTracks returns only configured tracks.
 *
 * Spotify ambient tracks were once appended from a module cache that only an
 * uncalled function filled, so the list was always env + built-in. This row
 * pins that list exactly (same entries, same order, nothing appended).
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../music-player.js', () => ({
  getMusicPlayer: vi.fn(),
}));

describe('getAmbientTracks', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('returns exactly the built-in tracks, in order, with nothing appended', async () => {
    vi.stubEnv('AMBIENT_MUSIC_URLS', '');
    vi.stubEnv('AMBIENT_TRACK_1', 'https://example.test/one.mp3');
    vi.stubEnv('AMBIENT_TRACK_2', 'https://example.test/two.mp3');
    vi.stubEnv('AMBIENT_TRACK_3', 'https://example.test/three.mp3');
    vi.resetModules();

    // Built-in tracks read the env when the module loads, so import after stubbing.
    const { getAmbientTracks } = await import('../ambient-music.js');

    expect(getAmbientTracks()).toEqual([
      {
        name: 'Quiet Reflection',
        artist: 'Ambient',
        previewUrl: 'https://example.test/one.mp3',
        duration: 120000,
      },
      {
        name: 'Thinking Space',
        artist: 'Ambient',
        previewUrl: 'https://example.test/two.mp3',
        duration: 90000,
      },
      {
        name: 'Gentle Moments',
        artist: 'Ambient',
        previewUrl: 'https://example.test/three.mp3',
        duration: 120000,
      },
    ]);
  });
});
