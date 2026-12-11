/**
 * 20-second Celebratory Mini-Toast and opt-in Friday "Drop the Backpack" /
 * Sunday 4-Min Reset micro-ritual selectors.
 *
 * Strictly gated on `PERSONA_SIGNATURE_QUIRKS=on`, fail-closed `quirksAllowed()`
 * with `requireSoloOwner: true` (`audienceScope === 'solo_verified_owner'`),
 * zero module-level mutable state, and zero PII logged.
 *
 * @module agents/integrations/micro-ritual-selectors
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { quirksAllowed, type PlayfulGateSnapshot } from './quirk-gate.js';

const log = createLogger({ module: 'MicroRitualSelectors' });

export const MINI_TOAST_MAX_SEC = 20;
export const MINI_TOAST_MUSIC_SWELL_SEC = 12;

interface CelebratoryMiniToastPlan {
  readonly eligible: boolean;
  readonly reason: 'ok' | 'disabled' | 'gate_blocked' | 'not_earned' | 'call_cap';
  readonly maxDurationSec: number;
  readonly musicSwellSec: number;
  readonly hapticCue: 'earnedWinPop' | null;
  readonly speakerPersonaId: 'ferni' | 'jordan-taylor' | null;
  readonly direction: string | null;
}

/**
 * 20-second Celebratory Mini-Toast selector for major earned wins only
 * (never logins, streaks, or passive check-ins), max 1 per call.
 */
export function selectCelebratoryMiniToast(req: {
  readonly snapshot: PlayfulGateSnapshot | null | undefined;
  readonly earnedWin: boolean;
  readonly toastsThisCall?: number;
  readonly activePersonaId?: string;
  readonly env?: Env;
}): CelebratoryMiniToastPlan {
  const deny = (reason: CelebratoryMiniToastPlan['reason']): CelebratoryMiniToastPlan => ({
    eligible: false,
    reason,
    maxDurationSec: 0,
    musicSwellSec: 0,
    hapticCue: null,
    speakerPersonaId: null,
    direction: null,
  });

  if (!flagOn('PERSONA_SIGNATURE_QUIRKS', req.env ?? process.env)) return deny('disabled');
  if (!quirksAllowed(req.snapshot, { requireSoloOwner: true })) return deny('gate_blocked');
  if (req.earnedWin !== true) return deny('not_earned');
  if ((req.toastsThisCall ?? 0) >= 1) return deny('call_cap');

  const speakerPersonaId = req.activePersonaId === 'jordan-taylor' ? 'jordan-taylor' : 'ferni';
  log.info({ speakerPersonaId, maxDurationSec: MINI_TOAST_MAX_SEC }, 'MINI_TOAST_SELECTED');
  return {
    eligible: true,
    reason: 'ok',
    maxDurationSec: MINI_TOAST_MAX_SEC,
    musicSwellSec: MINI_TOAST_MUSIC_SWELL_SEC,
    hapticCue: 'earnedWinPop',
    speakerPersonaId,
    direction:
      'Offer a crisp, warm two-sentence mini-toast (under twenty seconds) honoring the real effort behind this win—never praise streaks or app usage.',
  };
}

type WeeklyMicroRitualKind = 'friday_drop_the_backpack' | 'sunday_four_min_reset';

interface WeeklyMicroRitualPlan {
  readonly eligible: boolean;
  readonly reason: 'ok' | 'disabled' | 'gate_blocked' | 'not_opted_in' | 'outside_window';
  readonly ritual: WeeklyMicroRitualKind | null;
  readonly targetDurationSec: number;
  readonly leadPersonaId: 'alex-chen' | 'ferni' | null;
  readonly prompt: string | null;
}

function localWeekdayAndHour(now: Date, timeZone: string): { weekday: string; hour: number } {
  const format = (tz: string): { weekday: string; hour: number } => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(now);
    const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 'NaN');
    return { weekday, hour };
  };
  try {
    return format(timeZone);
  } catch {
    return format('UTC');
  }
}

/**
 * Opt-in Friday 90-second "Drop the Backpack" (Fri 16:00-19:59 local) and
 * Sunday 4-minute Reset (Sun 17:00-21:59 local) micro-ritual selector.
 */
export function selectWeeklyMicroRitual(req: {
  readonly snapshot: PlayfulGateSnapshot | null | undefined;
  readonly optedIn: boolean;
  readonly now?: Date;
  readonly timeZone?: string;
  readonly env?: Env;
}): WeeklyMicroRitualPlan {
  const deny = (reason: WeeklyMicroRitualPlan['reason']): WeeklyMicroRitualPlan => ({
    eligible: false,
    reason,
    ritual: null,
    targetDurationSec: 0,
    leadPersonaId: null,
    prompt: null,
  });

  if (!flagOn('PERSONA_SIGNATURE_QUIRKS', req.env ?? process.env)) return deny('disabled');
  if (!quirksAllowed(req.snapshot, { requireSoloOwner: true })) return deny('gate_blocked');
  if (req.optedIn !== true) return deny('not_opted_in');

  const { weekday, hour } = localWeekdayAndHour(req.now ?? new Date(), req.timeZone ?? 'UTC');
  if (weekday === 'Fri' && hour >= 16 && hour < 20) {
    log.info({ ritual: 'friday_drop_the_backpack' }, 'WEEKLY_MICRO_RITUAL_SELECTED');
    return {
      eligible: true,
      reason: 'ok',
      ritual: 'friday_drop_the_backpack',
      targetDurationSec: 90,
      leadPersonaId: 'ferni',
      prompt:
        'Ninety-second Friday Drop the Backpack: name one win worth keeping and one unfinished stressor to park until Monday at nine.',
    };
  }
  if (weekday === 'Sun' && hour >= 17 && hour < 22) {
    log.info({ ritual: 'sunday_four_min_reset' }, 'WEEKLY_MICRO_RITUAL_SELECTED');
    return {
      eligible: true,
      reason: 'ok',
      ritual: 'sunday_four_min_reset',
      targetDurationSec: 240,
      leadPersonaId: 'alex-chen',
      prompt:
        'Four-minute Sunday Reset: clear one nagging dread in two minutes with Alex, then lock one tiny Monday anchor with Maya.',
    };
  }
  return deny('outside_window');
}
