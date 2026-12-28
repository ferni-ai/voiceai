/**
 * iOS ActivityKit Live Activity push-to-start sender (`IOS_LIVE_ACTIVITY_PUSH`, off by default).
 *
 * Reads only `push_live_activity_tokens` (separate from alert `push_devices`),
 * sends `apns-push-type: liveactivity` + `aps.event: "start"` over the shared
 * `ApnsSender` HTTP/2 JWT signer, and forgets tokens Apple marks dead (410,
 * BadDeviceToken, Unregistered). Lock-screen alert copy never includes caller
 * names or private words.
 *
 * @module services/ios-live-activity-push
 */
import { flagOn, type Env } from '../config/env-flag.js';
import { createLogger } from '../utils/safe-logger.js';
import { getApnsSender, type ApnsSender } from './apns-sender.js';
import { listLiveActivityTokens, unregisterDevice, type PushDevice } from './push-devices.js';

const log = createLogger({ module: 'ios-live-activity-push' });

interface LiveActivityStartInput {
  personaId?: string;
  personaName?: string;
}

interface IosLiveActivityPushDeps {
  env?: Env;
  sender: () => ApnsSender | null;
  tokens: (userId: string) => Promise<PushDevice[]>;
  forget: (userId: string, token: string) => Promise<unknown>;
  now?: () => number;
}

const defaultDeps: IosLiveActivityPushDeps = {
  sender: getApnsSender,
  tokens: listLiveActivityTokens,
  forget: unregisterDevice,
};

const SAFE_PERSONA_NAMES: Readonly<Record<string, string>> = {
  ferni: 'Ferni',
  maya: 'Maya',
  peter: 'Peter',
  alex: 'Alex',
  jordan: 'Jordan',
  nayan: 'Nayan',
};

/**
 * Remotely start a Call Live Activity on the member's iPhones.
 * Returns true only when Apple accepted the push-to-start for at least one token.
 * Never throws.
 */
export async function sendIosLiveActivityStart(
  userId: string,
  input: LiveActivityStartInput = {},
  deps: IosLiveActivityPushDeps = defaultDeps
): Promise<boolean> {
  try {
    if (!flagOn('IOS_LIVE_ACTIVITY_PUSH', deps.env ?? process.env)) return false;
    const sender = deps.sender();
    if (!sender) return false;

    const tokens = (await deps.tokens(userId)).filter((d) => d.bundleId === sender.topic);
    if (tokens.length === 0) return false;

    const cleanPersonaId = (input.personaId ?? 'ferni').trim().toLowerCase();
    const safeId = Object.hasOwn(SAFE_PERSONA_NAMES, cleanPersonaId) ? cleanPersonaId : 'ferni';
    const safeName = SAFE_PERSONA_NAMES[safeId] ?? 'Ferni';
    const startedAt = Math.floor((deps.now?.() ?? Date.now()) / 1000);

    const payload = {
      attributesType: 'CallActivityAttributes',
      attributes: { startedAt },
      contentState: {
        state: 'arriving',
        personaID: safeId,
        personaName: safeName,
        muted: false,
      },
      alert: {
        title: safeName,
        body: `${safeName} is ready whenever you are.`,
      },
    };

    const results = await Promise.all(
      tokens.map(async (d) => sender.sendLiveActivityStart(d, payload))
    );
    const dead = tokens.filter((_, i) => results[i]?.dead);
    await Promise.all(dead.map(async (d) => deps.forget(userId, d.token)));

    const delivered = results.filter((r) => r.ok).length;
    log.info(
      { userId, personaId: safeId, tokens: tokens.length, delivered, removed: dead.length },
      'iOS Live Activity push-to-start'
    );
    return delivered > 0;
  } catch (error) {
    log.warn({ error: String(error), userId }, 'iOS Live Activity push-to-start failed');
    return false;
  }
}
