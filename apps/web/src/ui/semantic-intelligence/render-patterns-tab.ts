/**
 * Renderer for the Patterns (temporal & behavioral) tab.
 *
 * @module ui/semantic-intelligence/render-patterns-tab
 */

import { ICONS } from './icons.js';
import { renderEmptyTeaser, renderLoadingState } from './render-states.js';
import type { BehavioralContext, TemporalContext } from './types.js';

function renderTemporalSection(temporal: TemporalContext): string {
  return `
    <div class="semantic-patterns-section">
      <h4 class="semantic-patterns-section__title">
        <span class="semantic-patterns-section__icon">${ICONS.clock}</span>
        Time Patterns
      </h4>
      <div class="semantic-patterns-cards">
        ${
          temporal.bestTimeOfDay
            ? `
          <div class="semantic-pattern-card">
            <div class="semantic-pattern-card__visual">
              ${temporal.bestTimeOfDay.toLowerCase().includes('morning') ? ICONS.sun : ICONS.moon}
            </div>
            <div class="semantic-pattern-card__content">
              <span class="semantic-pattern-card__label">Best time</span>
              <span class="semantic-pattern-card__value">${temporal.bestTimeOfDay}</span>
            </div>
          </div>
        `
            : ''
        }
        ${
          temporal.currentEnergy
            ? `
          <div class="semantic-pattern-card">
            <div class="semantic-pattern-card__visual">${ICONS.battery}</div>
            <div class="semantic-pattern-card__content">
              <span class="semantic-pattern-card__label">Energy now</span>
              <span class="semantic-pattern-card__value">${temporal.currentEnergy}</span>
            </div>
          </div>
        `
            : ''
        }
        ${
          temporal.seasonalPattern
            ? `
          <div class="semantic-pattern-card">
            <div class="semantic-pattern-card__visual">${ICONS.sun}</div>
            <div class="semantic-pattern-card__content">
              <span class="semantic-pattern-card__label">Seasonal</span>
              <span class="semantic-pattern-card__value">${temporal.seasonalPattern}</span>
            </div>
          </div>
        `
            : ''
        }
      </div>
    </div>
  `;
}

function renderBehavioralSection(behavioral: BehavioralContext): string {
  return `
    <div class="semantic-patterns-section">
      <h4 class="semantic-patterns-section__title">
        <span class="semantic-patterns-section__icon">${ICONS.brain}</span>
        Behavioral Patterns
      </h4>

      ${
        behavioral.emotionalBaseline
          ? `
        <div class="semantic-emotional-baseline">
          <div class="semantic-emotional-baseline__emotion">
            <span class="semantic-emotional-baseline__label">Your baseline</span>
            <span class="semantic-emotional-baseline__value">${behavioral.emotionalBaseline.dominantEmotion}</span>
          </div>
          <div class="semantic-emotional-baseline__stability">
            <span class="semantic-emotional-baseline__label">Stability</span>
            <div class="semantic-emotional-baseline__bar">
              <div class="semantic-emotional-baseline__fill" style="width: ${Math.round(behavioral.emotionalBaseline.stability * 100)}%"></div>
            </div>
            <span class="semantic-emotional-baseline__percent">${Math.round(behavioral.emotionalBaseline.stability * 100)}%</span>
          </div>
        </div>
      `
          : ''
      }

      ${
        behavioral.sabotagePatterns && behavioral.sabotagePatterns.length > 0
          ? `
        <div class="semantic-sabotage-patterns">
          <span class="semantic-sabotage-patterns__title">Patterns worth watching</span>
          ${behavioral.sabotagePatterns
            .slice(0, 3)
            .map(
              (p) => `
            <div class="semantic-sabotage-pattern">
              <span class="semantic-sabotage-pattern__icon">${ICONS.eye}</span>
              <span class="semantic-sabotage-pattern__text">${p.pattern}</span>
              <span class="semantic-sabotage-pattern__frequency">${p.frequency}x</span>
            </div>
          `
            )
            .join('')}
        </div>
      `
          : ''
      }
    </div>
  `;
}

export function renderPatternsTab(
  temporal: TemporalContext | null,
  behavioral: BehavioralContext | null,
  isLoading: boolean
): string {
  if (isLoading) {
    return renderLoadingState('Connecting the dots...');
  }

  if (!temporal && !behavioral) {
    return renderEmptyTeaser('patterns');
  }

  return `
    <div class="semantic-patterns-hero">
      <div class="semantic-patterns-hero__icon">${ICONS.activity}</div>
      <div class="semantic-patterns-hero__content">
        <h3 class="semantic-patterns-hero__title">Your Rhythms</h3>
        <p class="semantic-patterns-hero__subtitle">
          Patterns I've noticed in how you move through your days
        </p>
      </div>
    </div>

    ${temporal ? renderTemporalSection(temporal) : ''}
    ${behavioral ? renderBehavioralSection(behavioral) : ''}
  `;
}
