/**
 * Lazy loader for the `livekit-client` ESM SDK.
 *
 * Keeps the ~420 KB WebRTC client out of the initial entry bundle and avoids a
 * render-blocking `<script>` in `index.html`. Callers either await `loadLiveKit()`
 * on demand when connecting or warm the chunk during idle time via `prefetchLiveKit()`.
 *
 * Tests that stub `window.LiveKit` continue to work without loading the real SDK.
 *
 * @module services/livekit-loader
 */

import { createLogger } from '../utils/logger.js';

const log = createLogger('LiveKitLoader');

export interface LiveKitModule {
  Room: new (options?: Record<string, unknown>) => unknown;
  RoomEvent?: Record<string, string>;
  Track?: { Kind: { Audio: string; Video: string } };
}

let cachedPromise: Promise<LiveKitModule> | null = null;

/** Load the LiveKit SDK on demand (reusing a test-injected `window.LiveKit` when present). */
export async function loadLiveKit(): Promise<LiveKitModule> {
  if (typeof window !== 'undefined' && window.LiveKit) {
    return window.LiveKit;
  }
  cachedPromise ??= import('livekit-client')
    .then((mod) => mod as unknown as LiveKitModule)
    .catch((error: unknown) => {
      cachedPromise = null;
      throw error;
    });
  return cachedPromise;
}

/** Warm the lazy `livekit-client` chunk during browser idle time without blocking paint. */
export function prefetchLiveKit(): void {
  if (typeof window === 'undefined' || window.LiveKit || cachedPromise) return;
  const trigger = (): void => {
    void loadLiveKit().catch((error: unknown) => {
      log.debug('Idle LiveKit prefetch skipped', { error: String(error) });
    });
  };
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(trigger, { timeout: 4000 });
  } else {
    window.setTimeout(trigger, 2000);
  }
}
