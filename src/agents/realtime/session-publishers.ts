import { createSessionBindings } from '../../utils/session-bindings.js';
import type { FrontendPublisher, PublisherConfig, RoomRef } from './frontend-publisher.js';
import { wireRememberMoment } from './remember-moment-ports.js';
import { setMemorySavedSender } from '../../tools/domains/memory/memory-saved-sender.js';
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  initFrontendSignal,
  resetFrontendSignal,
} from '../../services/communication/frontend-signal.js';

type FrontendPublisherCtor = new (room?: RoomRef, config?: PublisherConfig) => FrontendPublisher;
let PublisherCtor: FrontendPublisherCtor | null = null;

/** Registered once by frontend-publisher.ts at module load to avoid a static cycle. */
export function registerFrontendPublisherClass(ctor: FrontendPublisherCtor): void {
  PublisherCtor = ctor;
}

function createPublisher(room?: RoomRef, config?: PublisherConfig): FrontendPublisher {
  if (!PublisherCtor) {
    throw new Error('FrontendPublisher class not registered; import frontend-publisher.js first');
  }
  return new PublisherCtor(room, config);
}

const publishers = createSessionBindings<FrontendPublisher>();

/**
 * The publisher for a call's room.
 *
 * Pass the session ID whenever the caller has it. Without one, the publisher is
 * found only while a single call is live; otherwise this returns a publisher
 * with no room, whose sends are dropped rather than delivered to another caller.
 */
export function getFrontendPublisher(sessionId?: string): FrontendPublisher {
  return publishers.resolve(sessionId) ?? createPublisher();
}

/**
 * Create the publisher for a call's room. Call {@link releaseFrontendPublisher}
 * when the session ends.
 */
export function initializeFrontendPublisher(
  sessionId: string,
  room: RoomRef,
  config?: PublisherConfig,
  env: Env = process.env
): FrontendPublisher {
  const publisher = createPublisher(room, config);
  publishers.bind(sessionId, publisher);
  // The call's signals (conversation_end, wrap_up, reply tone, ...) go out through this
  // room. Bound here, not by each entry path: the multi-agent path never registered them,
  // so every goodbye's conversation_end found no callback and the app never hung up.
  // APP_HANGUP_SIGNAL (kill switch, default on) off: not bound here, as before.
  if (flagOn('APP_HANGUP_SIGNAL', env)) {
    initFrontendSignal(sessionId, async (type, data) => {
      if (publisher.isConnected()) await publisher.sendData(type, data ?? {});
    });
  }
  // A call's room is reachable from here on, so tools may announce to it (REMEMBER_MOMENT).
  wireRememberMoment(getFrontendPublisher);
  // ...and memory writers may tell it a memory was kept (memory_saved, CLIENT_SIGNALS_V2).
  setMemorySavedSender((id, type, payload) => getFrontendPublisher(id).sendData(type, payload));
  return publisher;
}

/** Drop a session's publisher so nothing can publish to its room after the call. */
export function releaseFrontendPublisher(sessionId: string): void {
  const publisher = publishers.resolve(sessionId);
  publisher?.setRoom(null);
  publishers.release(sessionId);
  resetFrontendSignal(sessionId);
}

/** Drop every session's publisher (for tests). */
export function resetFrontendPublisher(): void {
  publishers.clear();
}
