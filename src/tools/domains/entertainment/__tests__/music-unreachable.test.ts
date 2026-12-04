/**
 * #4747: when iTunes can't be reached (timeout, error, open circuit) every music reply says so,
 * and never "couldn't find", which is kept for a search that really found nothing. iTunes is
 * stubbed at fetch; the audio player is a stub that always starts. Names are fictional.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findTrack, MUSIC_UNREACHABLE, searchItunes } from '../../../../services/itunes.js';
import { resetAllCircuitBreakers } from '../../../../utils/circuit-breaker.js';
import { playAmbientMusic } from '../ambient-play.js';
import { playViaItunes, searchMusic, suggestAndPlayMusic } from '../music.js';

vi.mock('../../../../config/environment.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isMusicEnabled: () => true,
}));
vi.mock('../../../../audio/index.js', async (importOriginal) => {
  const player = {
    isInitialized: () => true, waitForInitialization: async () => true, getSessionId: () => 's1',
    getState: () => 'ready', isCurrentlyPlaying: () => false, isPlaying: () => false,
    getCurrentPlayingTrack: () => null, playFromUrl: async () => true, crossfadeTo: async () => true,
    addToQueue: () => undefined,
  }; // prettier-ignore
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    getMusicPlayer: () => player,
    isMusicAvailable: () => ({ available: true, reason: 'stub player' }),
  };
});

type Backend = 'timeout' | 'error' | 'http503' | 'empty' | 'ok';
let backend: Backend = 'ok';
const TRACK = {
  trackId: 1, trackName: 'Cedar Porch', artistName: 'The Quiet Ferns', collectionName: 'Porch Songs',
  previewUrl: 'https://audio.example.test/p.m4a', primaryGenreName: 'Folk',
}; // prettier-ignore

async function fakeFetch(url: string): Promise<unknown> {
  if (!url.includes('itunes.apple.com')) throw new Error(`live call refused: ${url}`);
  if (backend === 'timeout') throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
  if (backend === 'error') throw new Error('socket hang up');
  const body =
    backend === 'ok' ? { resultCount: 1, results: [TRACK] } : { resultCount: 0, results: [] };
  return {
    ok: backend !== 'http503',
    status: backend === 'http503' ? 503 : 200,
    json: async () => body,
  };
}

const FAILURES: Backend[] = ['timeout', 'error', 'http503'];
const replies = {
  playMusic: () => playViaItunes('Harbor Lights by Marigold Static'),
  ambient: () => playAmbientMusic('rainy day folk'),
  searchMusic: () => searchMusic('Velvet Orchard'),
  suggestMusic: () => suggestAndPlayMusic('relaxing'),
};

beforeEach(() => {
  resetAllCircuitBreakers();
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
});
afterEach(() => {
  vi.unstubAllGlobals();
  backend = 'ok';
});

describe('music when iTunes cannot be reached (#4747)', () => {
  it.each(FAILURES)(
    'searchItunes marks a %s as unavailable, not as zero results found',
    async (b) => {
      backend = b;
      expect(await searchItunes('Harbor Lights')).toEqual({
        resultCount: 0,
        results: [],
        unavailable: true,
      });
    }
  );

  it('a search that really finds nothing is not marked unavailable', async () => {
    backend = 'empty';
    const empty = await searchItunes('Velvet Orchard');
    expect([empty.resultCount, empty.unavailable]).toEqual([0, undefined]);
    expect(await findTrack('Velvet Orchard')).toEqual({ found: false, error: expect.stringContaining("Couldn't find") });
  }); // prettier-ignore

  it('an open circuit reads as unreachable, without asking iTunes', async () => {
    backend = 'error';
    for (let i = 0; i < 5; i++) await searchItunes('Slow Tide');
    const calls = vi.mocked(fetch).mock.calls.length;
    expect(await findTrack('Slow Tide')).toEqual({ found: false, unavailable: true, error: MUSIC_UNREACHABLE });
    expect(await searchItunes('Slow Tide')).toEqual({ resultCount: 0, results: [], unavailable: true });
    expect(vi.mocked(fetch).mock.calls.length).toBe(calls);
  }); // prettier-ignore

  it.each(FAILURES.flatMap((b) => Object.keys(replies).map((tool) => [tool, b] as const)))(
    '%s on a backend %s says music is unreachable',
    async (tool, b) => {
      backend = b;
      expect(await replies[tool as keyof typeof replies]()).toBe(MUSIC_UNREACHABLE);
    }
  );

  it.each(Object.keys(replies))(
    '%s on a real not-found never says music is unreachable',
    async (tool) => {
      backend = 'empty';
      const reply = await replies[tool as keyof typeof replies]();
      expect(reply).not.toBe(MUSIC_UNREACHABLE);
      expect(reply).not.toMatch(/reachable/i);
    }
  );

  it("the unreachable line says it failed and never says it couldn't find anything", () => {
    expect(MUSIC_UNREACHABLE).toMatch(/isn't reachable right now/);
    expect(MUSIC_UNREACHABLE).not.toMatch(/couldn't find|no results|not found/i);
  });
});
