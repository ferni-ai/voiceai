/**
 * Sidekick acting: Ferni acts each sidekick out instead of a stock icon
 * floating beside him. Off by default (the sidekickActing switch in
 * config/motion-flags.ts); avatar-sidekicks.ui.ts asks here first.
 *
 * @module ui/sidekick-acting
 */

import { isMotionFlagOn } from '../../config/motion-flags.js';
import { propAllowed, SKIPPED_WHEN_ACTING } from './props.js';

export { playActedProp, type ActedProp, type ActOptions } from './play-prop.js';

const lastByIcon = new Map<string, number>();
let lastAt: number | null = null;

export function isSidekickActingOn(): boolean {
  return isMotionFlagOn('sidekickActing');
}

/**
 * Whether this sidekick may show now. Always true with the switch off; with it
 * on, props are rare (props.ts) and a few icons are skipped. Records the show.
 */
export function takeActedPropTurn(icon: string, now = Date.now()): boolean {
  if (!isSidekickActingOn()) return true;
  if (SKIPPED_WHEN_ACTING.has(icon)) return false;
  if (!propAllowed(icon, now, { lastAt, lastByIcon })) return false;
  lastAt = now;
  lastByIcon.set(icon, now);
  return true;
}

/** Forget when props last showed (tests, dispose). */
export function resetActedPropHistory(): void {
  lastAt = null;
  lastByIcon.clear();
}
