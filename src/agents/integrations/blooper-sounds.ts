/**
 * BLOOPER_SOUNDS (off | shadow | on): now and then Ferni sneezes or hiccups
 * in a quiet stretch, a real recorded one, and says "oh, excuse me!" on the
 * caller's next turn (quirk-note.ts owns it, as it owns the snore). The tiny
 * slips that make a friend sound like a person in a room.
 *
 * Rare by design: only one call in CALLS_WITH_A_BLOOPER gets one at all,
 * decided when the call starts, and that call gets at most one, in a quiet of
 * BLOOPER_QUIET after the first few exchanges. Never on a heavy moment, while
 * another clip plays, or once the call is ending (voiced-presence.ts's quiet
 * watcher reads those).
 *
 * The clips are Pixabay recordings Seth picked (sneeze, hiccup). They are not
 * in this public repo: Pixabay's licence forbids redistributing them
 * standalone. They are read from BLOOPER_SOUND_DIR (default
 * `<cwd>/private-sounds/bloopers`, ignored by git) as 24 kHz mono 16-bit WAVs
 * whose names start with `sneeze` or `hiccup`. No clips: nothing plays.
 * Shadow logs BLOOPER_SOUNDS when one would play and plays nothing.
 *
 * @module agents/integrations/blooper-sounds
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { flagModeOf, type Env } from '../../config/env-flag.js';
import { recordQuirk } from '../../services/session/quirk-log.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { PresenceDeps, PresenceTiming } from './presence-watcher.js';
import { pcmFromWav } from './presence-clips.js';

const log = createLogger({ module: 'BlooperSounds' });

/** One call in this many gets a blooper. */
const CALLS_WITH_A_BLOOPER = 4;
/** Past the first exchanges, in an easy pause longer than the whistle's. */
const BLOOPER_QUIET: PresenceTiming = { minTurns: 4, quietMs: [7000, 12000], chance: 0.5 };

/** At most one blooper per caller in this long, across calls. */
export const BLOOPER_EVERY_MS = 3 * 24 * 60 * 60 * 1000;
/** Callers whose last blooper is remembered; the oldest goes first. */
const MAX_CALLERS = 5000;

type Kind = 'sneeze' | 'hiccup';
interface Blooper {
  pcm: ArrayBuffer;
  file: string;
  kind: Kind;
}

/** When each caller last heard one (this process; a restart forgets, which only allows one sooner). */
const lastFor = new Map<string, number>();

function heardLately(userId: string | undefined, now: number): boolean {
  const at = userId ? lastFor.get(userId) : undefined;
  return at !== undefined && now - at < BLOOPER_EVERY_MS;
}

function noteHeard(userId: string | undefined, now: number): void {
  if (!userId) return;
  lastFor.delete(userId);
  lastFor.set(userId, now);
  if (lastFor.size > MAX_CALLERS) lastFor.delete(lastFor.keys().next().value as string);
}

/** Tests: forget every caller's last blooper. */
export function forgetBloopers(): void {
  lastFor.clear();
}

export interface BlooperDeps {
  /** Run `sound` on the call's quiet watcher (voiced-presence.ts). */
  watch: (sound: Pick<PresenceDeps, 'play' | 'stop'>, timing: PresenceTiming) => () => void;
  /** Play on the direct track through the sound gate; false if it can't now. */
  play: (pcm: ArrayBuffer, label: string) => boolean;
  stop: () => void;
  sessionId: () => string | undefined;
  /** The caller, for the across-calls bound (userData.userId). */
  userId: () => string | undefined;
  personaId: () => string;
  env: Env;
  rng: () => number;
  cwd?: string;
}

function kindOf(file: string): Kind | null {
  if (!file.endsWith('.wav')) return null;
  if (file.startsWith('sneeze')) return 'sneeze';
  if (file.startsWith('hiccup')) return 'hiccup';
  return null;
}

/** The readable sneeze/hiccup WAVs in `dir`. Missing, not a folder, or unreadable: skipped, never thrown. */
function loadBloopers(dir: string): Blooper[] {
  let files: string[];
  try {
    files = readdirSync(dir).sort();
  } catch {
    return [];
  }
  return files.flatMap((file) => {
    const kind = kindOf(file);
    if (!kind) return [];
    try {
      const pcm = pcmFromWav(readFileSync(join(dir, file)));
      return pcm ? [{ pcm, file, kind }] : [];
    } catch {
      return [];
    }
  });
}

/** Start this call's blooper watch; returns its cleanup. A no-op when off, unlucky or without clips. */
export function startBlooper(deps: BlooperDeps): () => void {
  const mode = flagModeOf('BLOOPER_SOUNDS', deps.env);
  if (mode === 'off' || deps.rng() >= 1 / CALLS_WITH_A_BLOOPER) return () => undefined;
  const dir = deps.env.BLOOPER_SOUND_DIR ?? join(deps.cwd ?? process.cwd(), 'private-sounds');
  const clips = loadBloopers(join(dir, 'bloopers'));
  if (clips.length === 0) {
    log.info({ sessionId: deps.sessionId(), mode, reason: 'no_clips' }, 'BLOOPER_SOUNDS_SKIP');
    return () => undefined;
  }
  let done = false;
  let endsAt = 0;
  const play = (quietMs: number): boolean => {
    if (done) return false;
    const sessionId = deps.sessionId();
    if (heardLately(deps.userId(), Date.now())) {
      done = true;
      log.info({ sessionId, mode, reason: 'recent' }, 'BLOOPER_SOUNDS_SKIP');
      return false;
    }
    const { pcm, file, kind } = clips[Math.floor(deps.rng() * clips.length)] ?? clips[0];
    log.info({ sessionId, mode, kind, file, quietMs }, 'BLOOPER_SOUNDS');
    if (mode === 'shadow') {
      done = true;
      return false;
    }
    const label = `blooper:${file}`;
    if (!deps.play(pcm, label)) return false;
    done = true;
    noteHeard(deps.userId(), Date.now());
    endsAt = Date.now() + pcm.byteLength / 48; // 24 kHz s16le
    // He says "excuse me" on the caller's next turn (quirk-note.ts).
    recordQuirk(
      sessionId,
      { kind, source: 'clip', personaId: deps.personaId(), clip: label, ownIt: true },
      deps.env
    );
    return true;
  };
  const stop = (): void => {
    if (Date.now() < endsAt) deps.stop();
    endsAt = 0;
  };
  return deps.watch({ play, stop }, BLOOPER_QUIET);
}
