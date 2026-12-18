/**
 * Renderers for Insights, Open Loops, and Commitments tabs.
 *
 * @module ui/semantic-intelligence/render-primary-tabs
 */

import { capitalize, formatRelativeDate } from './formatters.js';
import { ICONS, PERSONA_COLORS } from './icons.js';
import { renderEmptyTeaser, renderLoadingState } from './render-states.js';
import type { Commitment, OpenLoop, SemanticInsight } from './types.js';

function renderInsightCard(insight: SemanticInsight, index: number): string {
  const sourceKey = insight.source.toLowerCase() as keyof typeof ICONS;
  const personaIcon = ICONS[sourceKey] ?? ICONS.ferni;
  const personaColor = PERSONA_COLORS[sourceKey] ?? PERSONA_COLORS.ferni;

  const priorityIcon =
    insight.priority === 'critical'
      ? ICONS.bellRing
      : insight.priority === 'high'
        ? ICONS.sparkles
        : ICONS.lightbulb;

  return `
    <div class="semantic-insight-card priority-${insight.priority}" style="animation-delay: ${index * 60}ms">
      <div class="semantic-insight-card__persona" style="--persona-color: ${personaColor}">
        <span class="semantic-insight-card__persona-icon">${personaIcon}</span>
        <span class="semantic-insight-card__persona-name">${capitalize(insight.source)}</span>
      </div>
      <div class="semantic-insight-card__body">
        <div class="semantic-insight-card__priority">
          <span class="semantic-insight-card__priority-icon">${priorityIcon}</span>
        </div>
        <p class="semantic-insight-card__content">${insight.insight}</p>
        ${
          insight.context
            ? `
          <p class="semantic-insight-card__context">${insight.context}</p>
        `
            : ''
        }
      </div>
    </div>
  `;
}

export function renderInsightsTab(insights: SemanticInsight[], isLoading: boolean): string {
  if (isLoading) {
    return renderLoadingState("Gathering what I've noticed...");
  }

  if (insights.length === 0) {
    return renderEmptyTeaser('insights');
  }

  return `
    <div class="semantic-insights-hero">
      <div class="semantic-insights-hero__icon">${ICONS.brain}</div>
      <div class="semantic-insights-hero__content">
        <h3 class="semantic-insights-hero__title">Patterns I'm noticing</h3>
        <p class="semantic-insights-hero__subtitle">
          ${insights.length} insight${insights.length !== 1 ? 's' : ''} from your conversations
        </p>
      </div>
    </div>

    <div class="semantic-insights-feed">
      ${insights
        .slice(0, 6)
        .map((insight, i) => renderInsightCard(insight, i))
        .join('')}
    </div>

    ${
      insights.length > 6
        ? `
      <div class="semantic-show-more">
        <span class="semantic-show-more__text">
          + ${insights.length - 6} more insights
        </span>
      </div>
    `
        : ''
    }
  `;
}

export function renderLoopsTab(loops: OpenLoop[], isLoading: boolean): string {
  if (isLoading) {
    return renderLoadingState('Checking what we left open...');
  }

  if (loops.length === 0) {
    return renderEmptyTeaser('loops');
  }

  const typeIcons: Record<string, string> = {
    advice: ICONS.lightbulb,
    intention: ICONS.target,
    event: ICONS.calendar,
    question: ICONS.helpCircle,
  };

  const typeLabels: Record<string, string> = {
    advice: 'Advice to revisit',
    intention: 'Intention you set',
    event: 'Upcoming event',
    question: 'Question to explore',
  };

  return `
    <div class="semantic-loops-hero">
      <div class="semantic-loops-hero__icon">${ICONS.repeat}</div>
      <div class="semantic-loops-hero__content">
        <h3 class="semantic-loops-hero__title">Things I'm tracking</h3>
        <p class="semantic-loops-hero__subtitle">
          ${loops.length} open loop${loops.length !== 1 ? 's' : ''} worth following up on
        </p>
      </div>
    </div>

    <div class="semantic-loops-grid">
      ${loops
        .map(
          (loop, i) => `
        <div class="semantic-loop-card" style="animation-delay: ${i * 60}ms">
          <div class="semantic-loop-card__header">
            <span class="semantic-loop-card__icon">${typeIcons[loop.type] ?? ICONS.bookmark}</span>
            <span class="semantic-loop-card__type">${typeLabels[loop.type] ?? loop.type}</span>
          </div>
          <p class="semantic-loop-card__content">${loop.content}</p>
          <div class="semantic-loop-card__footer">
            <span class="semantic-loop-card__context">${loop.context || ''}</span>
            <span class="semantic-loop-card__date">${formatRelativeDate(loop.created)}</span>
          </div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

export function renderCommitmentsTab(commitments: Commitment[], isLoading: boolean): string {
  if (isLoading) {
    return renderLoadingState("Checking what I'm holding for you...");
  }

  const all = [...commitments];
  if (all.length === 0) {
    return renderEmptyTeaser('commitments');
  }

  const typeConfig: Record<string, { icon: string; label: string; color: string }> = {
    remember: {
      icon: ICONS.heartHandshake,
      label: 'Remembering',
      color: 'var(--color-ferni-on-surface)',
    },
    check_back: {
      icon: ICONS.bellRing,
      label: 'Checking back',
      color: 'var(--color-maya-on-surface)',
    },
    avoid: {
      icon: ICONS.shieldCheck,
      label: 'Boundary',
      color: 'var(--color-alex-on-surface)',
    },
    follow_up: {
      icon: ICONS.repeat,
      label: 'Following up',
      color: 'var(--color-peter-on-surface)',
    },
  };

  const byType = all.reduce<Record<string, Commitment[]>>((acc, c) => {
    const existing = acc[c.type] ?? [];
    acc[c.type] = [...existing, c];
    return acc;
  }, {});

  return `
    <div class="semantic-commitments-hero">
      <div class="semantic-commitments-hero__icon">${ICONS.heartHandshake}</div>
      <div class="semantic-commitments-hero__content">
        <h3 class="semantic-commitments-hero__title">What I'm holding for you</h3>
        <p class="semantic-commitments-hero__subtitle">
          ${all.length} thing${all.length !== 1 ? 's' : ''} I won't forget
        </p>
      </div>
    </div>

    <div class="semantic-commitments-stats">
      ${Object.entries(byType)
        .map(([type, items]) => {
          const config = typeConfig[type] ?? {
            icon: ICONS.bookmark,
            label: type,
            color: 'var(--color-accent-text)',
          };
          return `
          <div class="semantic-commitment-stat" style="--stat-color: ${config.color}">
            <span class="semantic-commitment-stat__icon">${config.icon}</span>
            <span class="semantic-commitment-stat__value">${items.length}</span>
            <span class="semantic-commitment-stat__label">${config.label}</span>
          </div>
        `;
        })
        .join('')}
    </div>

    <div class="semantic-commitments-list">
      ${all
        .slice(0, 8)
        .map((c, i) => {
          const config = typeConfig[c.type] ?? {
            icon: ICONS.bookmark,
            label: c.type,
            color: 'var(--color-accent-text)',
          };
          return `
          <div class="semantic-commitment-card" style="animation-delay: ${i * 50}ms; --commitment-color: ${config.color}">
            <div class="semantic-commitment-card__icon">${config.icon}</div>
            <div class="semantic-commitment-card__body">
              <p class="semantic-commitment-card__content">${c.content}</p>
              <span class="semantic-commitment-card__type">${config.label}</span>
            </div>
          </div>
        `;
        })
        .join('')}
    </div>

    ${
      all.length > 8
        ? `
      <div class="semantic-show-more">
        <span class="semantic-show-more__text">+ ${all.length - 8} more things I'm holding</span>
      </div>
    `
        : ''
    }
  `;
}
