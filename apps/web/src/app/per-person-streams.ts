/**
 * Team insights and voice events belong to one person, so they start only
 * once Firebase Auth has answered, and only for a signed-in uid.
 *
 * They used to start with the device id at app load, before auth was ready:
 * a signed-in user's GET /api/team-insights went out as ?userId=device_...
 * (app audit 2026-11-16, item 6). The server answers both from the verified
 * token. Someone signed out at load is watched instead: signing in does not
 * reload the page, so the streams start when their uid arrives.
 */

import { onAuthStateChange } from '../services/firebase-auth.service.js';
import { getSignedInUid } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('PerPersonStreams');

/** Both streams start at most once per page, whichever path gets there first. */
let started = false;
let generation = 0;
let authUnsubscribe: (() => void) | null = null;
let crossTeamMod: typeof import('../services/cross-team-notifications.service.js') | null = null;
let voiceEventsMod: typeof import('../services/voice-events.service.js') | null = null;

async function startFor(uid: string, gen: number): Promise<void> {
  if (started || gen !== generation) return;
  started = true;
  let crossTeam: typeof import('../services/cross-team-notifications.service.js');
  let voiceEvents: typeof import('../services/voice-events.service.js');
  try {
    [crossTeam, voiceEvents] = await Promise.all([
      import('../services/cross-team-notifications.service.js'),
      import('../services/voice-events.service.js'),
    ]);
  } catch (error) {
    if (gen === generation) started = false;
    throw error;
  }
  if (gen !== generation) return;
  crossTeamMod = crossTeam;
  voiceEventsMod = voiceEvents;
  crossTeam.initCrossTeamNotifications(uid);
  voiceEvents.initVoiceEvents(uid);
}

/** Dispose both per-person streams if started and cancel any pending auth listener or in-flight load. */
export function disposePerPersonStreams(): void {
  generation += 1;
  authUnsubscribe?.();
  authUnsubscribe = null;
  crossTeamMod?.disposeCrossTeamNotifications();
  voiceEventsMod?.disposeVoiceEvents();
  crossTeamMod = null;
  voiceEventsMod = null;
  started = false;
}

/** Start both streams once the uid of a signed-in person arrives, then stop listening. */
function startOnSignIn(gen: number): void {
  if (gen !== generation) return;
  authUnsubscribe?.();
  authUnsubscribe = null;
  let signedIn = false;
  let subscribed = false; // the listener runs once inside onAuthStateChange, before it returns
  const unsubscribe = onAuthStateChange((state) => {
    if (signedIn || gen !== generation || !state.uid) return;
    signedIn = true;
    if (subscribed) {
      unsubscribe();
      if (authUnsubscribe === unsubscribe) authUnsubscribe = null;
    }
    startFor(state.uid, gen).catch((error) => log.warn('Per-person streams did not start after sign-in', error));
  });
  subscribed = true;
  if (signedIn || gen !== generation) {
    unsubscribe();
  } else {
    authUnsubscribe = unsubscribe;
  }
}

/**
 * Start both streams for the signed-in person; returns the uid used, or null
 * when nobody is signed in yet (they start later, on sign-in).
 */
export async function startPerPersonStreams(): Promise<string | null> {
  const gen = generation;
  const uid = await getSignedInUid();
  if (gen !== generation) return null;
  if (!uid) {
    startOnSignIn(gen);
    return null;
  }
  await startFor(uid, gen);
  return gen === generation ? uid : null;
}
