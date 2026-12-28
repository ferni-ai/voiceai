/**
 * Sanctuary Entrance & Exit Animations
 *
 * @module ui/sanctuary/animations
 */

import { DURATION, EASING, prefersReducedMotion } from '../../config/animation-constants.js';

export async function animateSanctuaryIn(container: HTMLElement | null): Promise<void> {
  if (!container || prefersReducedMotion()) return;

  return new Promise((resolve) => {
    container.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: DURATION.SLOW,
      easing: EASING.STANDARD,
    });

    const content = container.querySelector('.sanctuary-content');
    content?.animate(
      [
        { opacity: 0, transform: 'scale(0.96) translateY(20px)' },
        { opacity: 1, transform: 'scale(1) translateY(0)' },
      ],
      { duration: DURATION.MODERATE, easing: EASING.EXPO_OUT }
    );

    const sections = container.querySelectorAll('.sanctuary-section');
    sections.forEach((section, i) => {
      (section as HTMLElement).animate(
        [
          { opacity: 0, transform: 'translateY(16px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        {
          duration: DURATION.MODERATE,
          delay: 100 + i * 80,
          easing: EASING.EXPO_OUT,
          fill: 'both',
        }
      );
    });

    setTimeout(resolve, DURATION.MODERATE + 300);
  });
}

export async function animateSanctuaryOut(container: HTMLElement | null): Promise<void> {
  if (!container || prefersReducedMotion()) return;

  return new Promise((resolve) => {
    const content = container.querySelector('.sanctuary-content');

    content?.animate(
      [
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 0, transform: 'scale(0.96)' },
      ],
      { duration: DURATION.SLOW, easing: EASING.STANDARD }
    );

    container.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: DURATION.SLOW,
      easing: EASING.STANDARD,
    });

    setTimeout(resolve, DURATION.SLOW);
  });
}
