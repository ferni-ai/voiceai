/**
 * Haptic feedback and speaking heartbeat for Mobile Delights UI.
 *
 * @module ui/mobile-delights/haptics
 */

import { createLogger } from '../../utils/logger.js';
import type { TrackedTimeoutFn } from './types.js';

const log = createLogger('MobileDelights');

let hapticsEnabled = false;
let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
let isSpeaking = false;

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabled = enabled;
}

export function isHapticsEnabled(): boolean {
  return hapticsEnabled;
}

/**
 * Trigger haptic feedback
 * @param pattern - Duration in ms, or array of [vibrate, pause, vibrate, ...]
 */
export function vibrate(pattern: number | number[]): boolean {
  if (!hapticsEnabled) return false;

  try {
    if ('vibrate' in navigator && typeof navigator.vibrate === 'function') {
      return navigator.vibrate(pattern);
    }
  } catch {
    // Vibration not supported (iOS, or blocked)
  }
  return false;
}

/**
 * Trigger a success haptic pattern
 */
export function hapticSuccess(): void {
  vibrate([20, 50, 30]);
}

/**
 * Trigger an error haptic pattern
 */
export function hapticError(): void {
  vibrate([50, 30, 50, 30, 50]);
}

/**
 * Trigger a gentle notification haptic
 */
export function hapticNotify(): void {
  vibrate(15);
}

function startHeartbeat(trackedTimeout: TrackedTimeoutFn): void {
  if (isSpeaking || !hapticsEnabled) return;

  isSpeaking = true;

  // Heartbeat pattern: thump-thump... thump-thump...
  // Subtle and rhythmic, like a calm heartbeat
  let beatCount = 0;

  heartbeatInterval = setInterval(() => {
    beatCount++;

    // Double-beat pattern (like a real heartbeat)
    if (beatCount % 4 === 1) {
      vibrate(15); // First beat (stronger)
    } else if (beatCount % 4 === 2) {
      trackedTimeout(() => vibrate(8), 150); // Second beat (softer, quick follow)
    }
    // Beats 3 and 4 are rest
  }, 500); // ~60 BPM resting heart rate
}

function stopHeartbeat(): void {
  isSpeaking = false;

  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }
}

export function initHapticFeedback(trackedTimeout: TrackedTimeoutFn): void {
  // Listen for speaking state
  window.addEventListener('ferni:avatar-speaking', ((e: CustomEvent) => {
    if (e.detail.speaking) {
      startHeartbeat(trackedTimeout);
    } else {
      stopHeartbeat();
    }
  }) as EventListener);

  log.debug('Haptic feedback initialized');
}

export function disposeHapticFeedback(): void {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }
}
