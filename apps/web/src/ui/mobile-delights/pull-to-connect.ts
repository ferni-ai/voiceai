/**
 * Pull-to-connect gesture interaction for Mobile Delights UI.
 *
 * @module ui/mobile-delights/pull-to-connect
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { createLogger } from '../../utils/logger.js';
import { pauseAvatarEyeTracking } from '../eye-tracking.ui.js';
import { vibrate } from './haptics.js';
import type { PullState, TrackedTimeoutFn } from './types.js';

const log = createLogger('MobileDelights');

const pullState: PullState = {
  isTracking: false,
  startY: 0,
  currentY: 0,
  progress: 0,
  isActivated: false,
};

let onConnectRequestCallback: () => void = () => {};
let trackedTimeoutFn: TrackedTimeoutFn = (fn, ms) => setTimeout(fn, ms);

function handlePullStart(e: TouchEvent): void {
  if (e.touches.length !== 1) return;

  const touch = e.touches[0];
  if (!touch) return;

  // Only start tracking if on avatar
  const target = e.target as HTMLElement;
  if (!target.closest('.avatar-container, #coachAvatar')) {
    return;
  }

  pullState.isTracking = true;
  pullState.startY = touch.clientY;
  pullState.currentY = touch.clientY;
  pullState.progress = 0;
  pullState.isActivated = false;

  // Pause eye tracking during pull
  pauseAvatarEyeTracking(2000);
}

function handlePullMove(e: TouchEvent): void {
  if (!pullState.isTracking || e.touches.length !== 1) return;

  const touch = e.touches[0];
  if (!touch) return;

  pullState.currentY = touch.clientY;
  const delta = pullState.currentY - pullState.startY;

  // Only track downward pulls
  if (delta < 0) {
    pullState.progress = 0;
    return;
  }

  e.preventDefault(); // Prevent scroll during pull

  // Calculate progress (0 to 1)
  const threshold = 120;
  pullState.progress = Math.min(1, delta / threshold);

  // Update visual feedback
  updatePullFeedback(pullState.progress, delta);

  // Activate at threshold
  if (pullState.progress >= 1 && !pullState.isActivated) {
    pullState.isActivated = true;
    vibrate([30, 20, 50]); // Success pattern
  }
}

function handlePullEnd(): void {
  if (!pullState.isTracking) return;

  if (pullState.isActivated) {
    // Trigger connection
    onConnectRequestCallback();

    // Celebration feedback
    const avatar = document.querySelector('#coachAvatar');
    if (avatar) {
      avatar.classList.add('pull-activated');
      trackedTimeoutFn(() => avatar.classList.remove('pull-activated'), 500);
    }
  }

  // Reset
  resetPullFeedback();
  pullState.isTracking = false;
  pullState.progress = 0;
  pullState.isActivated = false;
}

function createPullIndicator(): void {
  const indicator = document.createElement('div');
  indicator.className = 'pull-indicator';
  indicator.innerHTML = `
    <div class="pull-indicator__ring"></div>
    <div class="pull-indicator__text">${t('mobile.pullToConnect')}</div>
  `;

  const avatarContainer = document.querySelector('.avatar-container');
  if (avatarContainer) {
    avatarContainer.appendChild(indicator);
  }
}

function updatePullFeedback(progress: number, delta: number): void {
  const avatar = document.querySelector('#coachAvatar') as HTMLElement;
  const avatarRing = document.querySelector('#avatarRing') as HTMLElement;
  const indicator = document.querySelector('.pull-indicator') as HTMLElement;

  if (avatar) {
    // Scale up slightly and move down
    const scale = 1 + progress * 0.08;
    const translateY = Math.min(delta * 0.3, 30);
    avatar.style.transform = `scale(${scale}) translateY(${translateY}px)`;
  }

  if (avatarRing) {
    // Ring expands
    const ringScale = 1 + progress * 0.15;
    avatarRing.style.transform = `scale(${ringScale})`;
    avatarRing.style.opacity = String(0.5 + progress * 0.5);
  }

  if (indicator) {
    indicator.style.opacity = String(progress);
    indicator.style.transform = `translateY(${progress * 20}px) scale(${0.8 + progress * 0.2})`;

    if (progress >= 1) {
      indicator.classList.add('ready');
      indicator.querySelector('.pull-indicator__text')!.textContent = t('mobile.releaseToConnect');
    } else {
      indicator.classList.remove('ready');
      indicator.querySelector('.pull-indicator__text')!.textContent = t('mobile.pullToConnect');
    }
  }
}

function resetPullFeedback(): void {
  const avatar = document.querySelector('#coachAvatar') as HTMLElement;
  const avatarRing = document.querySelector('#avatarRing') as HTMLElement;
  const indicator = document.querySelector('.pull-indicator') as HTMLElement;

  if (avatar) {
    avatar.style.transition = `transform ${DURATION.MODERATE}ms ${EASING.SPRING}`;
    avatar.style.transform = '';
    trackedTimeoutFn(() => {
      avatar.style.transition = '';
    }, DURATION.MODERATE);
  }

  if (avatarRing) {
    avatarRing.style.transition = `transform ${DURATION.MODERATE}ms ${EASING.SPRING}, opacity ${DURATION.MODERATE}ms ease`;
    avatarRing.style.transform = '';
    avatarRing.style.opacity = '';
    trackedTimeoutFn(() => {
      avatarRing.style.transition = '';
    }, DURATION.MODERATE);
  }

  if (indicator) {
    indicator.style.opacity = '0';
    indicator.style.transform = '';
    indicator.classList.remove('ready');
  }
}

export function initPullToConnect(
  onConnectRequest: () => void,
  trackedTimeout: TrackedTimeoutFn
): void {
  onConnectRequestCallback = onConnectRequest;
  trackedTimeoutFn = trackedTimeout;

  const avatarContainer = document.querySelector('.avatar-container');
  if (!avatarContainer) {
    log.warn('Avatar container not found for pull-to-connect');
    return;
  }

  avatarContainer.addEventListener('touchstart', handlePullStart as EventListener, {
    passive: true,
  });
  document.addEventListener('touchmove', handlePullMove, { passive: false });
  document.addEventListener('touchend', handlePullEnd, { passive: true });

  // Create pull indicator
  createPullIndicator();

  log.debug('Pull-to-connect initialized');
}

export function disposePullToConnect(): void {
  document.removeEventListener('touchstart', handlePullStart);
  document.removeEventListener('touchmove', handlePullMove);
  document.removeEventListener('touchend', handlePullEnd);
}
