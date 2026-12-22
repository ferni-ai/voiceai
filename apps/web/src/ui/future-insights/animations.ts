/**
 * Entrance and exit animations for Future Insights UI.
 *
 * @module ui/future-insights/animations
 */

import { DURATION, EASING } from '../../config/animation-constants.js';

export function animateIn(container: HTMLElement): void {
  const backdrop = container.querySelector('.future-insights-backdrop') as HTMLElement;
  const content = container.querySelector('.future-insights-content') as HTMLElement;

  if (backdrop) {
    backdrop.style.opacity = '0';
    backdrop.animate([{ opacity: '0' }, { opacity: '1' }], {
      duration: DURATION.SLOW,
      easing: 'ease-out',
      fill: 'forwards',
    });
  }

  if (content) {
    content.style.opacity = '0';
    content.style.transform = 'scale(0.95) translateY(20px)';
    content.animate(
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

  // Stagger timeline nodes
  container.querySelectorAll('.future-insights-timeline__node').forEach((node, i) => {
    (node as HTMLElement).style.opacity = '0';
    (node as HTMLElement).animate(
      [
        { opacity: '0', transform: 'translateY(10px)' },
        { opacity: '1', transform: 'translateY(0)' },
      ],
      {
        duration: DURATION.NORMAL,
        easing: EASING.SPRING,
        fill: 'forwards',
        delay: DURATION.SLOW + i * 80,
      }
    );
  });
}

export async function animateOut(container: HTMLElement): Promise<void> {
  const backdrop = container.querySelector('.future-insights-backdrop') as HTMLElement;
  const content = container.querySelector('.future-insights-content') as HTMLElement;

  const animations: Animation[] = [];

  if (backdrop) {
    animations.push(
      backdrop.animate([{ opacity: '1' }, { opacity: '0' }], {
        duration: DURATION.NORMAL,
        easing: 'ease-out',
        fill: 'forwards',
      })
    );
  }

  if (content) {
    animations.push(
      content.animate(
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

  await Promise.all(animations.map((a) => a.finished));
}
