/**
 * After the call's farewell, the music stops queueing (#4843).
 *
 * Before this, Ferni said goodbye and 250 ms later the queue started the next
 * track, which played into a call that was ending. With MUSIC_ENDS_AT_GOODBYE
 * on, the moment the farewell is marked (call-farewell.ts) the queue is
 * dropped and the playing track is ducked, so no next track starts. If the
 * caller carries on, they can ask for music again. Only the player this call
 * owns is touched, and a call with no music player gets none created.
 *
 * @module agents/shared/music-at-goodbye
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { peekMusicPlayer } from '../../audio/index.js';

const log = createLogger({ module: 'music-at-goodbye' });

/** The part of the call's music player this needs. */
export interface GoodbyeMusicPlayer {
  getSessionId(): string | null;
  clearQueue(): number;
  isPlaying(): boolean;
  duck(): void;
}

/** The music player of the running process, if one exists (never creates one). */
export type MusicPlayerLookup = () => GoodbyeMusicPlayer | null;

/**
 * The farewell for `sessionId` was just said: drop its music queue and duck
 * the playing track. Returns how many queued tracks were dropped.
 */
export function endMusicAtFarewell(
  sessionId: string,
  env: Env = process.env,
  find: MusicPlayerLookup = peekMusicPlayer
): number {
  if (!flagOn('MUSIC_ENDS_AT_GOODBYE', env)) return 0;
  let player: GoodbyeMusicPlayer | null;
  try {
    player = find();
  } catch (error: unknown) {
    log.warn({ sessionId, error: String(error) }, 'MUSIC_AT_GOODBYE player lookup failed');
    return 0;
  }
  if (!player) return 0;
  const owner = player.getSessionId();
  if (owner && owner !== sessionId) return 0;
  const dropped = player.clearQueue();
  const playing = player.isPlaying();
  if (playing) player.duck();
  if (dropped > 0 || playing) {
    log.info({ sessionId, dropped, playing }, 'MUSIC_AT_GOODBYE queue dropped');
  }
  return dropped;
}
