/**
 * Renderer for the Self-Awareness tab.
 *
 * @module ui/semantic-intelligence/render-awareness-tab
 */

import { ICONS } from './icons.js';
import { renderEmptyTeaser, renderLoadingState } from './render-states.js';
import type { SelfAwarenessContext } from './types.js';

export function renderAwarenessTab(
  selfAwareness: SelfAwarenessContext | null,
  isLoading: boolean
): string {
  if (isLoading) {
    return renderLoadingState('Reflecting on your journey...');
  }

  if (!selfAwareness) {
    return renderEmptyTeaser('awareness');
  }

  const hasBlindSpots = selfAwareness.blindSpots.length > 0;
  const hasValuesMisalignment = selfAwareness.valuesMisalignment.length > 0;

  if (!hasBlindSpots && !hasValuesMisalignment) {
    return renderEmptyTeaser('awareness');
  }

  return `
    <div class="semantic-awareness-hero">
      <div class="semantic-awareness-hero__icon">${ICONS.eye}</div>
      <div class="semantic-awareness-hero__content">
        <h3 class="semantic-awareness-hero__title">Self-Awareness</h3>
        <p class="semantic-awareness-hero__subtitle">
          The mirrors I gently hold up for you
        </p>
      </div>
    </div>

    ${
      hasBlindSpots
        ? `
      <div class="semantic-awareness-section">
        <h4 class="semantic-awareness-section__title">
          <span class="semantic-awareness-section__icon">${ICONS.sparkles}</span>
          Patterns you might not see
        </h4>
        <div class="semantic-awareness-cards">
          ${selfAwareness.blindSpots
            .slice(0, 3)
            .map(
              (bs, i) => `
            <div class="semantic-awareness-card" style="animation-delay: ${i * 80}ms">
              <p class="semantic-awareness-card__area">${bs.area}</p>
              <p class="semantic-awareness-card__evidence">${bs.evidence}</p>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `
        : ''
    }

    ${
      hasValuesMisalignment
        ? `
      <div class="semantic-awareness-section">
        <h4 class="semantic-awareness-section__title">
          <span class="semantic-awareness-section__icon">${ICONS.compass}</span>
          Where actions meet values
        </h4>
        <div class="semantic-values-cards">
          ${selfAwareness.valuesMisalignment
            .slice(0, 3)
            .map(
              (v, i) => `
            <div class="semantic-values-card" style="animation-delay: ${i * 80}ms">
              <div class="semantic-values-card__value">
                <span class="semantic-values-card__label">You value</span>
                <span class="semantic-values-card__text">${v.value}</span>
              </div>
              <div class="semantic-values-card__divider">
                <span class="semantic-values-card__arrow">${ICONS.chevronRight}</span>
              </div>
              <div class="semantic-values-card__behavior">
                <span class="semantic-values-card__label">But I notice</span>
                <span class="semantic-values-card__text">${v.behavior}</span>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
        <p class="semantic-awareness-note">
          No judgment here. Just observations to reflect on when you're ready.
        </p>
      </div>
    `
        : ''
    }
  `;
}
