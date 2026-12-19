/**
 * Renderers for Relationships and Coaching tabs.
 *
 * @module ui/semantic-intelligence/render-relationships-coaching
 */

import { ICONS } from './icons.js';
import { renderEmptyTeaser, renderLoadingState } from './render-states.js';
import type { CoachingContext, RelationshipSummary } from './types.js';

export function renderRelationshipsTab(
  relationships: RelationshipSummary | null,
  isLoading: boolean
): string {
  if (isLoading) {
    return renderLoadingState('Looking at your world...');
  }

  if (!relationships || relationships.totalPeople === 0) {
    return renderEmptyTeaser('relationships');
  }

  return `
    <div class="semantic-relationships-hero">
      <div class="semantic-relationships-hero__icon">${ICONS.users}</div>
      <div class="semantic-relationships-hero__content">
        <h3 class="semantic-relationships-hero__title">Your People</h3>
        <p class="semantic-relationships-hero__subtitle">
          ${relationships.totalPeople} people in your world that we've talked about
        </p>
      </div>
    </div>

    <div class="semantic-relationships-grid">
      ${
        relationships.topSupporter
          ? `
        <div class="semantic-relationship-card semantic-relationship-card--supporter">
          <div class="semantic-relationship-card__icon">${ICONS.heart}</div>
          <div class="semantic-relationship-card__body">
            <span class="semantic-relationship-card__label">Your supporter</span>
            <span class="semantic-relationship-card__name">${relationships.topSupporter}</span>
            <span class="semantic-relationship-card__insight">Brings you energy</span>
          </div>
        </div>
      `
          : ''
      }

      ${
        relationships.mostMentioned
          ? `
        <div class="semantic-relationship-card semantic-relationship-card--mentioned">
          <div class="semantic-relationship-card__icon">${ICONS.messageCircle}</div>
          <div class="semantic-relationship-card__body">
            <span class="semantic-relationship-card__label">Most mentioned</span>
            <span class="semantic-relationship-card__name">${relationships.mostMentioned}</span>
            <span class="semantic-relationship-card__insight">On your mind often</span>
          </div>
        </div>
      `
          : ''
      }

      ${
        relationships.energyDrainer
          ? `
        <div class="semantic-relationship-card semantic-relationship-card--drainer">
          <div class="semantic-relationship-card__icon">${ICONS.battery}</div>
          <div class="semantic-relationship-card__body">
            <span class="semantic-relationship-card__label">Energy aware</span>
            <span class="semantic-relationship-card__name">${relationships.energyDrainer}</span>
            <span class="semantic-relationship-card__insight">Worth paying attention to</span>
          </div>
        </div>
      `
          : ''
      }
    </div>

    <div class="semantic-relationships-note">
      <span class="semantic-relationships-note__icon">${ICONS.eye}</span>
      <p class="semantic-relationships-note__text">
        I track who brings you energy and who drains it. This helps me understand your world better.
      </p>
    </div>
  `;
}

export function renderCoachingTab(coaching: CoachingContext | null, isLoading: boolean): string {
  if (isLoading) {
    return renderLoadingState('Thinking about your growth...');
  }

  if (!coaching) {
    return renderEmptyTeaser('coaching');
  }

  return `
    <div class="semantic-coaching-hero">
      <div class="semantic-coaching-hero__icon">${ICONS.sprout}</div>
      <div class="semantic-coaching-hero__content">
        <h3 class="semantic-coaching-hero__title">How You Grow</h3>
        <p class="semantic-coaching-hero__subtitle">
          What I've learned about supporting you best
        </p>
      </div>
    </div>

    <div class="semantic-coaching-profile">
      ${
        coaching.learningStyle
          ? `
        <div class="semantic-coaching-card">
          <div class="semantic-coaching-card__icon">${ICONS.brain}</div>
          <div class="semantic-coaching-card__content">
            <span class="semantic-coaching-card__label">How you learn</span>
            <span class="semantic-coaching-card__value">${coaching.learningStyle}</span>
          </div>
        </div>
      `
          : ''
      }

      ${
        coaching.bestApproach
          ? `
        <div class="semantic-coaching-card">
          <div class="semantic-coaching-card__icon">${ICONS.compass}</div>
          <div class="semantic-coaching-card__content">
            <span class="semantic-coaching-card__label">What works</span>
            <span class="semantic-coaching-card__value">${coaching.bestApproach}</span>
          </div>
        </div>
      `
          : ''
      }
    </div>

    ${
      coaching.resistanceTopics.length > 0
        ? `
      <div class="semantic-coaching-boundaries">
        <h4 class="semantic-coaching-boundaries__title">
          <span class="semantic-coaching-boundaries__icon">${ICONS.shieldCheck}</span>
          Topics I approach gently
        </h4>
        <div class="semantic-coaching-boundaries__list">
          ${coaching.resistanceTopics
            .map((topic) => `<span class="semantic-coaching-boundary">${topic}</span>`)
            .join('')}
        </div>
        <p class="semantic-coaching-boundaries__note">
          These are areas where I tread carefully out of respect for you.
        </p>
      </div>
    `
        : ''
    }
  `;
}
