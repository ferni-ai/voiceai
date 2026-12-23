/**
 * "Show Ferni" flag. Off by default.
 *
 * When on, a live call shows a camera button beside Mute. Tapping it shares
 * the camera (or, on a computer, a screen or window) with Ferni, who sees a
 * still frame every few seconds and can talk about it. The agent side is
 * LIVE_VISION_CONTEXT (agents/multi-agent/live-vision-context.ts); with that
 * off, frames reach the room and are ignored.
 *
 * Turn it on for a build with VITE_SHOW_FERNI=true, or for one browser with
 * localStorage `ferni:flag:show-ferni` = 'true' ('false' forces it off).
 */

import { createLogger } from '../../utils/logger.js';

const log = createLogger('ShowFerniFlag');
export const SHOW_FERNI_STORAGE_KEY = 'ferni:flag:show-ferni';

export function isShowFerniOn(): boolean {
  try {
    const override = localStorage.getItem(SHOW_FERNI_STORAGE_KEY);
    if (override === 'true' || override === 'false') return override === 'true';
  } catch (error) {
    log.debug('localStorage unavailable for show-ferni flag', { error: String(error) });
  }
  return import.meta.env.VITE_SHOW_FERNI === 'true';
}
