/**
 * Avatar Sidekicks DOM Creation & GSAP Animation
 *
 * @module avatar-sidekicks/animator
 */

import { DURATION } from '../../config/animation-constants.js';
import { gsap } from '../../utils/gsap-setup.js';
import { createLogger } from '../../utils/logger.js';
import { playActedProp } from '../sidekick-acting/index.js';
import { SIDEKICK_ICONS, type ActiveSidekick, type PendingShow } from './icons.js';

const log = createLogger('AvatarSidekicks');

const toSeconds = (ms: number): number => ms / 1000;

export const SIDEKICK_YIELD_MS = 180;

export function cleanupSidekickElements(): void {
  document.querySelectorAll('.avatar-sidekicks-container').forEach((el) => el.remove());
  document.querySelectorAll('.sidekick-slot').forEach((el) => el.remove());
  document.querySelectorAll('.sidekick-icon').forEach((el) => el.remove());
}

export function createSidekickContainer(): {
  container: HTMLElement | null;
  leftSlot: HTMLElement | null;
  rightSlot: HTMLElement | null;
} {
  const coach = document.getElementById('coach');
  const avatarContainer = coach?.querySelector('.avatar-container') as HTMLElement | null;

  if (!coach || !avatarContainer) {
    log.debug('Avatar container not found');
    return { container: null, leftSlot: null, rightSlot: null };
  }

  // Create main container INSIDE the avatar-container so it inherits its position
  const container = document.createElement('div');
  container.className = 'avatar-sidekicks-container';
  container.setAttribute('aria-hidden', 'true');

  // Create left and right slots
  const leftSlot = document.createElement('div');
  leftSlot.className = 'sidekick-slot sidekick-slot--left';

  const rightSlot = document.createElement('div');
  rightSlot.className = 'sidekick-slot sidekick-slot--right';

  container.appendChild(leftSlot);
  container.appendChild(rightSlot);

  // Insert INSIDE avatar-container as a child
  // This way our absolute positioning works relative to the avatar
  avatarContainer.appendChild(container);

  log.debug('Sidekick container created');
  return { container, leftSlot, rightSlot };
}

export function fadeOutSidekick(leaving: ActiveSidekick): void {
  leaving.timeline.kill();
  gsap.to(leaving.element, {
    opacity: 0,
    scale: 0.96,
    duration: toSeconds(SIDEKICK_YIELD_MS),
    ease: 'sine.out',
    overwrite: true,
  });
}

export function mountStandardSidekick(
  show: PendingShow,
  slots: { leftSlot: HTMLElement | null; rightSlot: HTMLElement | null },
  onComplete: (element: HTMLElement) => void
): ActiveSidekick | null {
  const { icon, slot: position, duration, color, size, animation } = show;
  const slot = position === 'left' ? slots.leftSlot : slots.rightSlot;
  if (!slot) {
    log.warn('Slot not found for position:', position);
    return null;
  }

  const iconSvg = SIDEKICK_ICONS[icon];
  if (!iconSvg) {
    log.warn('Unknown sidekick icon:', icon);
    return null;
  }

  // Size mapping - larger for visibility beside the avatar
  const sizeMap = { sm: 24, md: 32, lg: 40 };
  const iconSize = sizeMap[size];

  // Create sidekick element
  const sidekick = document.createElement('div');
  sidekick.className = `sidekick-icon sidekick-icon--${position} sidekick-icon--${size}`;
  sidekick.innerHTML = iconSvg;
  sidekick.style.cssText = `
    color: ${color};
    width: ${iconSize}px;
    height: ${iconSize}px;
    opacity: 0;
    transform: scale(0) translateY(10px);
  `;

  // Style the SVG
  const svg = sidekick.querySelector('svg');
  if (svg) {
    svg.style.width = '100%';
    svg.style.height = '100%';
  }

  slot.appendChild(sidekick);

  // Create animation timeline
  const tl = gsap.timeline({
    onComplete: () => {
      onComplete(sidekick);
      sidekick.remove();
    },
  });

  // === ENTRANCE ===
  const entranceX = position === 'left' ? -15 : 15;
  tl.set(sidekick, { x: entranceX, opacity: 0, scale: 0.5, y: 8 });
  tl.to(sidekick, {
    x: 0,
    y: 0,
    opacity: 1,
    scale: 1,
    duration: toSeconds(DURATION.SLOW),
    ease: 'back.out(1.4)',
  });

  // === IDLE ANIMATION ===
  const idleDuration = duration - DURATION.SLOW - DURATION.NORMAL;
  applyIdleAnimation(tl, sidekick, animation, position, idleDuration);

  // === EXIT ===
  tl.to(sidekick, {
    x: position === 'left' ? -20 : 20,
    y: -15,
    opacity: 0,
    scale: 0.6,
    rotation: position === 'left' ? -15 : 15,
    duration: toSeconds(DURATION.NORMAL),
    ease: 'power2.in',
  });

  return { element: sidekick, timeline: tl };
}

function applyIdleAnimation(
  tl: gsap.core.Timeline,
  sidekick: HTMLElement,
  animation: string,
  position: 'left' | 'right',
  idleDuration: number
): void {
  switch (animation) {
    case 'float':
      tl.to(sidekick, {
        y: -5,
        duration: toSeconds(idleDuration / 4),
        ease: 'sine.inOut',
        yoyo: true,
        repeat: 3,
      });
      break;
    case 'pulse':
      tl.to(sidekick, {
        scale: 1.1,
        duration: toSeconds(idleDuration / 6),
        ease: 'power2.inOut',
        yoyo: true,
        repeat: 5,
      });
      break;
    case 'bounce':
      tl.to(sidekick, {
        y: -8,
        duration: toSeconds(DURATION.FAST),
        ease: 'power2.out',
      }).to(sidekick, {
        y: 0,
        duration: toSeconds(DURATION.FAST),
        ease: 'bounce.out',
        repeat: Math.floor(idleDuration / (DURATION.FAST * 2)) - 1,
        repeatDelay: toSeconds(DURATION.FAST),
      });
      break;
    case 'spin':
      tl.to(sidekick, {
        rotation: 360,
        duration: toSeconds(idleDuration),
        ease: 'none',
      });
      break;
    default:
      tl.to(sidekick, {
        y: -2,
        rotation: position === 'left' ? 3 : -3,
        duration: toSeconds(idleDuration),
        ease: 'sine.inOut',
        yoyo: true,
        repeat: 1,
      });
  }
}

export function mountActedSidekickProp(
  show: PendingShow,
  stage: HTMLElement,
  onComplete: (element: HTMLElement) => void
): ActiveSidekick {
  return playActedProp({
    icon: show.icon,
    svg: SIDEKICK_ICONS[show.icon] ?? '',
    slot: show.slot,
    durationMs: show.duration,
    container: stage,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    onDone: (element) => {
      onComplete(element);
      element.remove();
    },
  });
}
