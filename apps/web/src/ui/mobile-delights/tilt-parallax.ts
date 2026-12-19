/**
 * Device tilt parallax interaction for Mobile Delights UI.
 *
 * @module ui/mobile-delights/tilt-parallax
 */

import { createLogger } from '../../utils/logger.js';
import type { TiltState } from './types.js';

const log = createLogger('MobileDelights');

const tiltState: TiltState = {
  enabled: false,
  hasPermission: false,
  beta: 0,
  gamma: 0,
  smoothBeta: 0,
  smoothGamma: 0,
};

let tiltFrame: number | null = null;

function handleDeviceOrientation(event: DeviceOrientationEvent): void {
  if (!tiltState.enabled) return;

  // beta: front-to-back tilt (-180 to 180)
  // gamma: left-to-right tilt (-90 to 90)
  tiltState.beta = event.beta ?? 0;
  tiltState.gamma = event.gamma ?? 0;
  if (tiltFrame === null) tiltFrame = requestAnimationFrame(updateTiltParallax);
}

/** Runs only while the tilt is easing toward the latest orientation event. */
function updateTiltParallax(): void {
  tiltFrame = null;
  if (!tiltState.enabled || document.hidden) return;

  // Smooth interpolation for organic feel
  const smoothing = 0.1;
  tiltState.smoothBeta += (tiltState.beta - tiltState.smoothBeta) * smoothing;
  tiltState.smoothGamma += (tiltState.gamma - tiltState.smoothGamma) * smoothing;

  // Convert tilt to avatar offset (subtle movement)
  // Gamma (left-right): -90 to 90 -> -8px to 8px
  // Beta (front-back): typically 0-90 when held upright -> -4px to 4px
  const maxOffset = 8;
  const xOffset = (tiltState.smoothGamma / 45) * maxOffset;
  const yOffset = ((tiltState.smoothBeta - 45) / 45) * (maxOffset / 2);

  // Apply to avatar elements
  const avatar = document.querySelector('#coachAvatar') as HTMLElement;
  const avatarRing = document.querySelector('#avatarRing') as HTMLElement;

  // The separate `translate` property: `transform` belongs to GSAP and the speaking system
  if (avatar) {
    avatar.style.translate = `${xOffset}px ${yOffset}px`;
  }

  // Ring moves slightly less for depth effect
  if (avatarRing) {
    avatarRing.style.translate = `${xOffset * 0.5}px ${yOffset * 0.5}px`;
  }

  const moving = Math.abs(tiltState.beta - tiltState.smoothBeta) + Math.abs(tiltState.gamma - tiltState.smoothGamma);
  if (moving > 0.01) tiltFrame = requestAnimationFrame(updateTiltParallax);
}

export async function initTiltParallax(): Promise<void> {
  // Check if DeviceOrientationEvent is available
  if (!('DeviceOrientationEvent' in window)) {
    log.info('Device orientation not supported');
    return;
  }

  // iOS 13+ requires permission
  const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
  if (typeof DOE.requestPermission === 'function') {
    try {
      const permission = await DOE.requestPermission();
      if (permission === 'granted') {
        tiltState.hasPermission = true;
      } else {
        log.info('Device orientation permission denied');
        return;
      }
    } catch (error) {
      log.warn('Device orientation permission error:', error);
      return;
    }
  } else {
    // Non-iOS or older iOS
    tiltState.hasPermission = true;
  }

  // Start listening
  window.addEventListener('deviceorientation', handleDeviceOrientation);
  tiltState.enabled = true;
  tiltFrame = requestAnimationFrame(updateTiltParallax);

  // Add tilt-enabled class to avatar container
  const avatarContainer = document.querySelector('.avatar-container');
  if (avatarContainer) {
    avatarContainer.classList.add('tilt-enabled');
  }

  log.info('Tilt parallax enabled');
}

/**
 * Request tilt permission (for iOS - must be called from user gesture)
 */
export async function requestTiltPermission(): Promise<boolean> {
  const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
  if (typeof DOE.requestPermission !== 'function') {
    return true; // Permission not required
  }

  try {
    const permission = await DOE.requestPermission();
    if (permission === 'granted') {
      tiltState.hasPermission = true;
      if (!tiltState.enabled) {
        window.addEventListener('deviceorientation', handleDeviceOrientation);
        tiltState.enabled = true;
        tiltFrame = requestAnimationFrame(updateTiltParallax);
      }
      return true;
    }
  } catch (error) {
    log.warn('Tilt permission request failed:', error);
  }
  return false;
}

export function disposeTiltParallax(): void {
  if (tiltFrame) {
    cancelAnimationFrame(tiltFrame);
    tiltFrame = null;
  }
  window.removeEventListener('deviceorientation', handleDeviceOrientation);
}
