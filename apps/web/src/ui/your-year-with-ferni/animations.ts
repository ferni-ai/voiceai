/**
 * Enter/Exit animations for "Your Year with Ferni" Visualization
 *
 * @module ui/your-year-with-ferni/animations
 */

import { DURATION, EASING } from '../../config/animation-constants.js';

export async function animateYourYearIn(
  container: HTMLElement | null,
  modalDelay: number
): Promise<void> {
  if (!container) return;

  const modal = container.querySelector('.your-year-modal') as HTMLElement;

  // Animate overlay
  container.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: DURATION.SLOW,
    easing: EASING.STANDARD,
    fill: 'forwards',
  });

  // Animate modal
  modal?.animate(
    [
      { transform: 'scale(0.9)', opacity: 0 },
      { transform: 'scale(1)', opacity: 1 },
    ],
    {
      duration: DURATION.MODERATE,
      easing: EASING.SPRING,
      fill: 'forwards',
      delay: modalDelay,
    }
  );

  await new Promise((r) => setTimeout(r, DURATION.MODERATE + modalDelay));
}

export async function animateYourYearOut(container: HTMLElement | null): Promise<void> {
  if (!container) return;

  const modal = container.querySelector('.your-year-modal') as HTMLElement;

  modal?.animate(
    [
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(0.9)', opacity: 0 },
    ],
    {
      duration: DURATION.NORMAL,
      easing: EASING.STANDARD,
      fill: 'forwards',
    }
  );

  container.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: DURATION.NORMAL,
    easing: EASING.STANDARD,
    fill: 'forwards',
  });

  await new Promise((r) => setTimeout(r, DURATION.NORMAL));
}
