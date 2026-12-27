/**
 * Journey Modal Animations
 *
 * Entrance and exit motion choreography for mobile sheet and desktop modal
 * presentations of the Journey modal.
 *
 * @module journey/animations
 */

import { DURATION, EASING, safeAnimate } from '../../config/animation-constants.js';

export async function animateIn(modal: HTMLElement): Promise<void> {
  const backdrop = modal.querySelector('.journey-backdrop') as HTMLElement;
  const content = modal.querySelector('.journey-content') as HTMLElement;
  const isMobile = window.innerWidth <= 640;

  if (backdrop) {
    backdrop.style.opacity = '0';
    safeAnimate(backdrop, [{ opacity: '0' }, { opacity: '1' }], {
      duration: DURATION.SLOW,
      easing: 'ease-out',
      fill: 'forwards',
    });
  }

  if (content) {
    // Mobile: slide up from bottom (sheet-style)
    // Desktop: scale + fade from center
    if (isMobile) {
      content.style.opacity = '0';
      content.style.transform = 'translateY(100%)';
      safeAnimate(
        content,
        [
          { opacity: '0', transform: 'translateY(100%)' },
          { opacity: '1', transform: 'translateY(0)' },
        ],
        {
          duration: DURATION.MODERATE,
          easing: EASING.SPRING,
          fill: 'forwards',
        }
      );
    } else {
      content.style.opacity = '0';
      content.style.transform = 'scale(0.95) translateY(20px)';
      safeAnimate(
        content,
        [
          { opacity: '0', transform: 'scale(0.95) translateY(20px)' },
          { opacity: '1', transform: 'scale(1) translateY(0)' },
        ],
        {
          duration: DURATION.DELIBERATE,
          easing: EASING.SPRING,
          fill: 'forwards',
        }
      );
    }
  }
}

export async function animateOut(modal: HTMLElement): Promise<void> {
  const backdrop = modal.querySelector('.journey-backdrop') as HTMLElement;
  const content = modal.querySelector('.journey-content') as HTMLElement;
  const isMobile = window.innerWidth <= 640;

  const animations: Animation[] = [];

  if (backdrop) {
    animations.push(
      safeAnimate(backdrop, [{ opacity: '1' }, { opacity: '0' }], {
        duration: DURATION.NORMAL,
        easing: 'ease-out',
        fill: 'forwards',
      })
    );
  }

  if (content) {
    // Mobile: slide down (sheet-style)
    // Desktop: scale + fade out
    if (isMobile) {
      animations.push(
        safeAnimate(
          content,
          [
            { opacity: '1', transform: 'translateY(0)' },
            { opacity: '0', transform: 'translateY(100%)' },
          ],
          {
            duration: DURATION.NORMAL,
            easing: EASING.STANDARD,
            fill: 'forwards',
          }
        )
      );
    } else {
      animations.push(
        safeAnimate(
          content,
          [
            { opacity: '1', transform: 'scale(1) translateY(0)' },
            { opacity: '0', transform: 'scale(0.98) translateY(-10px)' },
          ],
          {
            duration: DURATION.NORMAL,
            easing: EASING.GENTLE,
            fill: 'forwards',
          }
        )
      );
    }
  }

  await Promise.all(animations.map((a) => a.finished));
}
