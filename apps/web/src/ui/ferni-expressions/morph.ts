/**
 * Text-to-icon and icon-to-text morph animations for Ferni Expressions UI.
 *
 * @module ui/ferni-expressions/morph
 */

import { DURATION } from '../../config/animation-constants.js';
import { gsap } from '../../utils/gsap-setup.js';

const toSeconds = (ms: number): number => ms / 1000;

let currentIconElement: HTMLElement | null = null;

export async function morphTextToIcon(
  iconSvg: string,
  _duration: number = 600
): Promise<HTMLElement | null> {
  const avatarText = document.getElementById('avatarText');
  const coachAvatar = document.getElementById('coachAvatar');

  if (!avatarText || !coachAvatar) return null;

  if (currentIconElement) {
    currentIconElement.remove();
    currentIconElement = null;
  }

  return new Promise((resolve) => {
    const tl = gsap.timeline();

    const iconContainer = document.createElement('div');
    iconContainer.className = 'morph-icon-container';
    iconContainer.innerHTML = iconSvg;
    iconContainer.style.cssText = `
      position: absolute;
      width: 28px;
      height: 28px;
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transform: scale(0);
      color: var(--color-text-secondary);
      pointer-events: none;
    `;
    const svg = iconContainer.querySelector('svg');
    if (svg) {
      svg.style.width = '100%';
      svg.style.height = '100%';
    }

    currentIconElement = iconContainer;

    tl.to(
      coachAvatar,
      { scaleY: 0.97, scaleX: 1.02, duration: toSeconds(DURATION.MICRO), ease: 'power2.in' },
      0
    );
    tl.to(
      avatarText,
      { scale: 0.7, opacity: 0.6, duration: toSeconds(DURATION.FAST), ease: 'power2.in' },
      0
    );
    tl.to(avatarText, {
      scale: 0,
      opacity: 0,
      duration: toSeconds(DURATION.FAST),
      ease: 'power3.in',
    });

    tl.call(() => {
      avatarText.parentElement?.appendChild(iconContainer);
      avatarText.style.visibility = 'hidden';
    });
    tl.to({}, { duration: toSeconds(DURATION.MICRO * 1.5) });

    tl.to(coachAvatar, {
      scaleY: 1.04,
      scaleX: 0.97,
      duration: toSeconds(DURATION.FAST),
      ease: 'power2.out',
    });
    tl.to(
      iconContainer,
      { scale: 1.15, opacity: 1, duration: toSeconds(DURATION.FAST), ease: 'back.out(2)' },
      '<'
    );

    tl.to(iconContainer, {
      scale: 1,
      duration: toSeconds(DURATION.NORMAL),
      ease: 'elastic.out(1, 0.6)',
    });
    tl.to(
      coachAvatar,
      { scaleY: 1, scaleX: 1, duration: toSeconds(DURATION.NORMAL), ease: 'elastic.out(1, 0.7)' },
      '<'
    );

    tl.call(() => {
      resolve(iconContainer);
    });
  });
}

export async function morphIconToText(iconElement?: HTMLElement | null): Promise<void> {
  const avatarText = document.getElementById('avatarText');
  const coachAvatar = document.getElementById('coachAvatar');

  if (!avatarText || !coachAvatar) return;

  const icon = iconElement ?? currentIconElement;

  return new Promise((resolve) => {
    const tl = gsap.timeline();

    if (icon) {
      tl.to(icon, { scale: 1.1, duration: toSeconds(DURATION.MICRO), ease: 'power2.in' }, 0);
      tl.to(icon, { scale: 0, opacity: 0, duration: toSeconds(DURATION.FAST), ease: 'power3.in' });
      tl.call(() => {
        icon.remove();
        currentIconElement = null;
      });
    }

    tl.to({}, { duration: toSeconds(DURATION.MICRO) });

    tl.call(() => {
      avatarText.style.visibility = 'visible';
    });
    tl.to(coachAvatar, {
      scaleY: 0.97,
      scaleX: 1.02,
      duration: toSeconds(DURATION.MICRO),
      ease: 'power2.in',
    });
    tl.to(avatarText, {
      scale: 1.1,
      opacity: 1,
      duration: toSeconds(DURATION.FAST),
      ease: 'back.out(2)',
    });

    tl.to(avatarText, {
      scale: 1,
      duration: toSeconds(DURATION.NORMAL),
      ease: 'elastic.out(1, 0.6)',
      clearProps: 'all',
    });
    tl.to(
      coachAvatar,
      {
        scaleY: 1,
        scaleX: 1,
        duration: toSeconds(DURATION.NORMAL),
        ease: 'elastic.out(1, 0.7)',
        clearProps: 'scaleX,scaleY',
      },
      '<'
    );

    tl.call(() => {
      resolve();
    });
  });
}

export function disposeMorphIcon(): void {
  currentIconElement?.remove();
  currentIconElement = null;
}
