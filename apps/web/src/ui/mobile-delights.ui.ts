/**
 * Mobile Delights UI - Magical Mobile Interactions
 *
 * Thin facade orchestrating tilt parallax, tap-to-look, pull-to-connect,
 * haptic heartbeat, immersive full-screen mode, and ambient glow breathing,
 * delegating feature modules and verbatim styles to ./mobile-delights/.
 *
 * @module ui/mobile-delights
 */

import { prefersReducedMotion } from '../config/animation-constants.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import {
  disposeHapticFeedback,
  hapticError,
  hapticNotify,
  hapticSuccess,
  initHapticFeedback,
  setHapticsEnabled,
  vibrate,
} from './mobile-delights/haptics.js';
import {
  disposeAmbientGlow,
  disposeImmersiveMode,
  disposeTapToLook,
  initAmbientGlow,
  initImmersiveMode,
  initTapToLook,
  setImmersiveMode,
} from './mobile-delights/immersive-ambient.js';
import { disposePullToConnect, initPullToConnect } from './mobile-delights/pull-to-connect.js';
import { getMobileDelightsBaseStyles } from './mobile-delights/styles-base.js';
import { getMobileDelightsImmersiveStyles } from './mobile-delights/styles-immersive.js';
import {
  disposeTiltParallax,
  initTiltParallax,
  requestTiltPermission,
} from './mobile-delights/tilt-parallax.js';
import type { MobileDelightsConfig, MobileDelightsCssTokens } from './mobile-delights/types.js';

const log = createLogger('MobileDelights');

// Track all setTimeout calls for proper cleanup
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

const MOBILE_DELIGHTS_CSS_TOKENS: MobileDelightsCssTokens = {
  personaPrimary: 'var(--persona-primary, #4a6741)',
  success: 'var(--color-success, #10b981)',
  readyRingShadow: '0 0 20px var(--color-success, #10b981)',
  personaGlow: 'var(--persona-glow, rgba(74, 103, 65, 0.3))',
  bgPrimary: 'var(--color-background-primary, #1a1612)',
  fadeInHintAnim: 'fadeInHint 0.5s ease 1s forwards',
  fs11: '11px',
  fs12: '12px',
  fs14: '14px',
  fs35r: '3.5rem',
  fs4r: '4rem',
  fs45r: '4.5rem',
  imp: '!important',
};

let isInitialized = false;
let config: Required<MobileDelightsConfig>;
let styleElement: HTMLStyleElement | null = null;

// Touch tracking for tap-to-look (exported for testing/debugging)
export let lastTouchPosition = { x: 0, y: 0 };

function injectStyles(): void {
  if (styleElement) return;

  styleElement = document.createElement('style');
  styleElement.id = 'mobile-delights-styles';
  styleElement.textContent =
    getMobileDelightsBaseStyles(MOBILE_DELIGHTS_CSS_TOKENS) +
    getMobileDelightsImmersiveStyles(MOBILE_DELIGHTS_CSS_TOKENS);

  document.head.appendChild(styleElement);
}

/**
 * Initialize all mobile delights
 */
export function initMobileDelights(options: MobileDelightsConfig = {}): void {
  if (isInitialized) {
    log.debug('Mobile delights already initialized');
    return;
  }

  // Skip most features if reduced motion is preferred
  const reducedMotion = prefersReducedMotion();

  config = {
    enableTiltParallax: options.enableTiltParallax ?? !reducedMotion,
    enableTapToLook: options.enableTapToLook ?? true,
    enablePullToConnect: options.enablePullToConnect ?? true,
    enableHaptics: options.enableHaptics ?? true,
    enableImmersiveMode: options.enableImmersiveMode ?? true,
    enableAmbientGlow: options.enableAmbientGlow ?? !reducedMotion,
    onConnectRequest: options.onConnectRequest ?? (() => {}),
    onPersonaSwipe: options.onPersonaSwipe ?? (() => {}),
  };

  setHapticsEnabled(config.enableHaptics);

  // Inject styles
  injectStyles();

  // Initialize features
  if (config.enableTiltParallax) {
    void initTiltParallax();
  }

  if (config.enableTapToLook) {
    initTapToLook((pos) => {
      lastTouchPosition = pos;
    }, trackedTimeout);
  }

  if (config.enablePullToConnect) {
    initPullToConnect(config.onConnectRequest, trackedTimeout);
  }

  if (config.enableImmersiveMode) {
    initImmersiveMode();
  }

  if (config.enableAmbientGlow) {
    initAmbientGlow();
  }

  // Listen for speaking state changes
  if (config.enableHaptics) {
    initHapticFeedback(trackedTimeout);
  }

  isInitialized = true;
  log.info('Mobile delights initialized', {
    tilt: config.enableTiltParallax,
    tap: config.enableTapToLook,
    pull: config.enablePullToConnect,
    haptics: config.enableHaptics,
    immersive: config.enableImmersiveMode,
    glow: config.enableAmbientGlow,
  });
}

/**
 * Dispose of all mobile delights
 */
export function disposeMobileDelights(): void {
  disposeTiltParallax();
  disposeHapticFeedback();
  disposeAmbientGlow();
  disposeTapToLook();
  disposePullToConnect();
  disposeImmersiveMode();

  // Remove styles
  if (styleElement) {
    styleElement.remove();
    styleElement = null;
  }

  isInitialized = false;
  log.debug('Mobile delights disposed');
}

export { requestTiltPermission, setImmersiveMode, vibrate, hapticSuccess, hapticError, hapticNotify };

export const mobileDelights = {
  init: initMobileDelights,
  dispose: disposeMobileDelights,
  requestTiltPermission,
  setImmersiveMode,
  vibrate,
  hapticSuccess,
  hapticError,
  hapticNotify,
};

export default mobileDelights;
