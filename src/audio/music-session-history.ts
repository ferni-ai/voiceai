/**
 * Session-scoped music history tracking for DJ callbacks and vibe continuity.
 *
 * Extracted from `music-player.ts` to isolate history state from LiveKit audio playback.
 */

import { createLogger } from '../utils/safe-logger.js';
import type { MusicTrack, SessionMusicEntry } from './music-player-types.js';

const log = createLogger({ module: 'MusicPlayer' });

export class MusicSessionHistory {
  private entries: SessionMusicEntry[] = [];

  add(track: MusicTrack, wasRequested: boolean, userMood?: string): void {
    this.entries.push({
      track,
      playedAt: Date.now(),
      userMood,
      wasRequested,
      wasFullyPlayed: false,
    });

    log.debug(
      { track: track.name, historySize: this.entries.length },
      '🎧 Added to session music history'
    );
  }

  markCurrentCompleted(): void {
    const latest = this.entries[this.entries.length - 1];
    if (latest) {
      latest.wasFullyPlayed = true;
    }
  }

  getAll(): SessionMusicEntry[] {
    return [...this.entries];
  }

  getRecent(count = 5): SessionMusicEntry[] {
    return this.entries.slice(-count);
  }

  hasPlayedArtist(artist: string): boolean {
    const target = artist.toLowerCase();
    return this.entries.some((entry) => entry.track.artist.toLowerCase() === target);
  }

  getVibe(): { genres: string[]; moods: string[]; artists: string[] } {
    const genres: string[] = [];
    const moods: string[] = [];
    const artists: string[] = [];

    for (const entry of this.entries) {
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

  clear(): void {
    this.entries = [];
  }
}
