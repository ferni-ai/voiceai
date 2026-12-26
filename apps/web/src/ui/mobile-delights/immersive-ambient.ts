/**
 * Tap-to-look, immersive full-screen mode, and ambient glow breathing
 * for Mobile Delights UI.
 *
 * @module ui/mobile-delights/immersive-ambient
 */

import { safeAnimate } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { createLogger } from '../../utils/logger.js';
import { avatarLookAt } from '../eye-tracking.ui.js';
import { isHapticsEnabled, vibrate } from './haptics.js';
import type { TrackedTimeoutFn } from './types.js';

const log = createLogger('MobileDelights');

let isImmersive = false;
let lastTapTime = 0;
let immersiveOverlay: HTMLElement | null = null;
let glowAnimation: Animation | null = null;

let onTouchPositionCallback: (pos: { x: number; y: number }) => void = () => {};
let trackedTimeoutFn: TrackedTimeoutFn = (fn, ms) => setTimeout(fn, ms);

function handleTapToLook(e: TouchEvent): void {
  // Only respond to single touches
  if (e.touches.length !== 1) return;

  const touch = e.touches[0];
  if (!touch) return;

  // Don't respond if touching interactive elements
  const target = e.target as HTMLElement;
  if (target.closest('button, a, input, .team-member, .settings-menu, .ferni-menu')) {
    return;
  }

  // Store position for potential use
  onTouchPositionCallback({ x: touch.clientX, y: touch.clientY });

  // Make avatar look at tap position
  avatarLookAt(touch.clientX, touch.clientY, 800);

  // Add a subtle "noticed" animation
  const avatar = document.querySelector('#coachAvatar');
  if (avatar) {
    avatar.classList.add('tap-noticed');
    trackedTimeoutFn(() => avatar.classList.remove('tap-noticed'), 300);
  }

  // Subtle haptic
  if (isHapticsEnabled()) {
    vibrate(10);
  }
}

export function initTapToLook(
  onTouchPosition: (pos: { x: number; y: number }) => void,
  trackedTimeout: TrackedTimeoutFn
): void {
  onTouchPositionCallback = onTouchPosition;
  trackedTimeoutFn = trackedTimeout;
  document.addEventListener('touchstart', handleTapToLook, { passive: true });
  log.debug('Tap-to-look initialized');
}

export function disposeTapToLook(): void {
  document.removeEventListener('touchstart', handleTapToLook);
}

function handleDoubleTap(e: TouchEvent): void {
  const now = Date.now();
  const timeSinceLastTap = now - lastTapTime;

  // Double tap detection (300ms window)
  if (timeSinceLastTap < 300 && timeSinceLastTap > 50) {
    e.preventDefault();
    toggleImmersiveMode();
  }

  lastTapTime = now;
}

function createImmersiveOverlay(): void {
  immersiveOverlay = document.createElement('div');
  immersiveOverlay.className = 'immersive-overlay';
  immersiveOverlay.innerHTML = `
    <div class="immersive-backdrop"></div>
    <div class="immersive-close-hint">${t('mobile.tapToExit')}</div>
  `;

  immersiveOverlay.addEventListener('click', () => {
    if (isImmersive) {
      toggleImmersiveMode();
    }
  });

  document.body.appendChild(immersiveOverlay);
}

function toggleImmersiveMode(): void {
  isImmersive = !isImmersive;

  const app = document.getElementById('app');
  const avatarContainer = document.querySelector('.avatar-container');

  if (isImmersive) {
    // Enter immersive mode
    document.body.classList.add('immersive-mode');
    app?.classList.add('immersive-active');
    avatarContainer?.classList.add('immersive-avatar');
    immersiveOverlay?.classList.add('active');

    // Hide non-essential elements
    document
      .querySelectorAll('.header h1, .header p, #teamRoster, .main, .controls-row')
      .forEach((el) => {
        (el as HTMLElement).style.opacity = '0';
        (el as HTMLElement).style.pointerEvents = 'none';
      });

    vibrate(30);
    log.info('Entered immersive mode');
  } else {
    // Exit immersive mode
    document.body.classList.remove('immersive-mode');
    app?.classList.remove('immersive-active');
    avatarContainer?.classList.remove('immersive-avatar');
    immersiveOverlay?.classList.remove('active');

    // Show elements again
    document
      .querySelectorAll('.header h1, .header p, #teamRoster, .main, .controls-row')
      .forEach((el) => {
        (el as HTMLElement).style.opacity = '';
        (el as HTMLElement).style.pointerEvents = '';
      });

    vibrate(20);
    log.info('Exited immersive mode');
  }
}

export function initImmersiveMode(): void {
  const avatarContainer = document.querySelector('.avatar-container');
  if (!avatarContainer) return;

  avatarContainer.addEventListener('touchend', handleDoubleTap as EventListener);
  createImmersiveOverlay();

  log.debug('Immersive mode initialized');
}

/**
 * Programmatically enter/exit immersive mode
 */
export function setImmersiveMode(enabled: boolean): void {
  if (enabled !== isImmersive) {
    toggleImmersiveMode();
  }
}

export function disposeImmersiveMode(): void {
  if (immersiveOverlay) {
    immersiveOverlay.remove();
    immersiveOverlay = null;
  }
}

export function initAmbientGlow(): void {
  const avatarContainer = document.querySelector('.avatar-container');
  if (!avatarContainer) return;

  // Add glow element
  const glowElement = document.createElement('div');
  glowElement.className = 'ambient-glow';
  avatarContainer.appendChild(glowElement);

  // Breathing on the compositor (it was a JS loop writing both every frame):
  // opacity 0.05-0.55 and scale up to 1.08 twice a ~7 s cycle
  glowAnimation = safeAnimate(
    glowElement,
    [
      { opacity: 0.3, transform: 'scale(1)' },
      { opacity: 0.55, transform: 'scale(1.08)' },
      { opacity: 0.3, transform: 'scale(1)' },
      { opacity: 0.05, transform: 'scale(1.08)' },
      { opacity: 0.3, transform: 'scale(1)' },
    ],
    { duration: 7000, easing: 'ease-in-out', iterations: Infinity }
  );

  log.debug('Ambient glow initialized');
}

export function disposeAmbientGlow(): void {
  glowAnimation?.cancel();
  glowAnimation = null;
}
