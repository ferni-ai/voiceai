/**
 * Session music history tracking and vibe aggregation helpers.
 *
 * @module MusicPlayer/SessionHistory
 */

import { createLogger } from '../../utils/safe-logger.js';
import type { MusicTrack, SessionMusicEntry } from './types.js';

const log = createLogger({ module: 'MusicPlayer' });

export function recordSessionTrack(
  history: SessionMusicEntry[],
  track: MusicTrack,
  wasRequested: boolean,
  userMood?: string
): void {
  history.push({
    track,
    playedAt: Date.now(),
    userMood,
    wasRequested,
    wasFullyPlayed: false,
  });

  log.debug(
    { track: track.name, historySize: history.length },
    '🎧 Added to session music history'
  );
}

export function markLastTrackCompleted(history: SessionMusicEntry[]): void {
  if (history.length > 0) {
    history[history.length - 1].wasFullyPlayed = true;
  }
}

export function hasArtistInHistory(history: SessionMusicEntry[], artist: string): boolean {
  const lower = artist.toLowerCase();
  return history.some((entry) => entry.track.artist.toLowerCase() === lower);
}

export function computeSessionVibe(history: SessionMusicEntry[]): {
  genres: string[];
  moods: string[];
  artists: string[];
} {
  const genres: string[] = [];
  const moods: string[] = [];
  const artists: string[] = [];

  for (const entry of history) {
    if (entry.track.genre && !genres.includes(entry.track.genre)) {
      genres.push(entry.track.genre);
    }
    if (entry.userMood && !moods.includes(entry.userMood)) {
      moods.push(entry.userMood);
    }
    if (!artists.includes(entry.track.artist)) {
      artists.push(entry.track.artist);
    }
  }

  return { genres, moods, artists };
}
