/**
 * Shared Web Audio API context singleton for the web app.
 *
 * Safari / iOS WebKit caps concurrent AudioContext instances per tab and
 * requires unlocking from a user gesture. Sharing one AudioContext across
 * audio effects, earcons, and ambient sounds prevents context exhaustion
 * and ensures one gesture unlocks all playback.
 */

let sharedCtx: AudioContext | null = null;

function resolveAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return ctor ?? null;
}

/** Return (or lazily create) the tab-wide AudioContext. */
export function getSharedAudioContext(): AudioContext {
  if (sharedCtx && sharedCtx.state !== 'closed') {
    return sharedCtx;
  }
  const Ctor = resolveAudioContextCtor();
  if (!Ctor) {
    throw new Error('Web Audio API is not supported in this browser');
  }
  sharedCtx = new Ctor();
  return sharedCtx;
}

/** Resume the shared AudioContext if suspended (call from user gesture). */
export function resumeSharedAudioContext(): Promise<void> {
  if (!sharedCtx || sharedCtx.state === 'running' || sharedCtx.state === 'closed') {
    return Promise.resolve();
  }
  return sharedCtx.resume().catch(() => undefined);
}

/** Reset singleton reference (tests only). */
export function resetSharedAudioContextForTests(): void {
  sharedCtx = null;
}
