/**
 * View templates for Relationship Insights Dashboard UI
 *
 * @module ui/relationship-insights/views
 */

import { t } from '../../i18n/index.js';
import { ICONS } from './icons.js';
import type {
  PriorityColors,
  RelationshipInsightsCssTokens,
  RelationshipInsightsState,
} from './types.js';

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function renderOverviewTab(state: RelationshipInsightsState): string {
  if (!state.data) return '';
  const { stats, strengthDistribution } = state.data;

  return `
    <!-- Stats Grid -->
    <div class="ri-stats-grid">
      <div class="ri-stat highlight">
        <div class="ri-stat-value">${stats.totalPeople}</div>
        <div class="ri-stat-label">${t('relationshipInsights.totalPeople')}</div>
      </div>
      <div class="ri-stat ${stats.needsAttention > 0 ? 'warning' : ''}">
        <div class="ri-stat-value">${stats.needsAttention}</div>
        <div class="ri-stat-label">${t('relationshipInsights.needAttention')}</div>
      </div>
      <div class="ri-stat">
        <div class="ri-stat-value">${stats.upcomingDates}</div>
        <div class="ri-stat-label">${t('relationshipInsights.upcomingDates')}</div>
      </div>
      <div class="ri-stat">
        <div class="ri-stat-value">${stats.averageStrength === null ? `<span class="ri-stat-empty">${t('relationshipInsights.notEnoughYet')}</span>` : `${stats.averageStrength}%`}</div>
        <div class="ri-stat-label">${t('relationshipInsights.avgStrength')}</div>
      </div>
    </div>
    
    <!-- Breakdown -->
    <div class="ri-breakdown">
      <div class="ri-breakdown-title">${t('relationshipInsights.byRelationship')}</div>
      <div class="ri-breakdown-items">
        <div class="ri-breakdown-item">
          <span class="ri-breakdown-icon">${ICONS.home}</span>
          <span class="ri-breakdown-label">${t('relationshipInsights.family')}</span>
          <span class="ri-breakdown-value">${stats.familyCount}</span>
        </div>
        <div class="ri-breakdown-item">
          <span class="ri-breakdown-icon">${ICONS.heart}</span>
          <span class="ri-breakdown-label">${t('relationshipInsights.friends')}</span>
          <span class="ri-breakdown-value">${stats.friendCount}</span>
        </div>
        <div class="ri-breakdown-item">
          <span class="ri-breakdown-icon">${ICONS.briefcase}</span>
          <span class="ri-breakdown-label">${t('relationshipInsights.colleagues')}</span>
          <span class="ri-breakdown-value">${stats.colleagueCount}</span>
        </div>
      </div>
    </div>
    
    <!-- Strength Distribution -->
    <div class="ri-strength-chart">
      <div class="ri-chart-title">${t('relationshipInsights.strength')}</div>
      <div class="ri-chart-bars">${strengthDistribution.length === 0 ? `<p class="ri-chart-empty">${t('relationshipInsights.strengthNotEnough')}</p>` : ''}
        ${strengthDistribution
          .map(
            (item) => `
          <div class="ri-chart-bar">
            <span class="ri-chart-bar-label">${item.label}</span>
            <div class="ri-chart-bar-track">
              <div class="ri-chart-bar-fill" style="width: ${item.value}%; background: ${item.color}"></div>
            </div>
            <span class="ri-chart-bar-value">${item.value}%</span>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

function renderInsightsTab(
  state: RelationshipInsightsState,
  priorityColors: PriorityColors
): string {
  if (!state.data) return '';
  const { insights } = state.data;

  if (insights.length === 0) {
    return `
      <div class="ri-empty">
        <div class="ri-empty-icon">${ICONS.sparkles}</div>
        <p>${t('relationshipInsights.noInsights')}<br/>${t('relationshipInsights.keepConnecting')}</p>
      </div>
    `;
  }

  return `
    <div class="ri-insights">
      ${insights
        .map(
          (insight) => `
        <div class="ri-insight" data-contact-id="${insight.contactId || ''}">
          <div class="ri-insight-priority" style="background: ${priorityColors[insight.priority]}"></div>
          <div class="ri-insight-content">
            <div class="ri-insight-title">${escapeHtml(insight.title)}</div>
            <div class="ri-insight-desc">${escapeHtml(insight.description)}</div>
            ${insight.contactName ? `<div class="ri-insight-contact">${escapeHtml(insight.contactName)}</div>` : ''}
          </div>
          ${insight.contactId ? `<div class="ri-insight-arrow">${ICONS.chevronRight}</div>` : ''}
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

function renderActivityTab(
  state: RelationshipInsightsState,
  priorityColors: PriorityColors,
  tokens: RelationshipInsightsCssTokens
): string {
  if (!state.data) return '';
  const { recentActivity } = state.data;

  // Create a 7x4 grid (28 days)
  const cells = [];
  for (let i = 0; i < 28; i++) {
    const dayData = recentActivity[i];
    const count = dayData?.count || 0;
    let level = 0;
    if (count > 0) level = 1;
    if (count > 2) level = 2;
    if (count > 4) level = 3;
    if (count > 6) level = 4;
    cells.push(
      `<div class="ri-activity-cell level-${level}" title="${dayData?.date || ''}: ${count} interactions"></div>`
    );
  }

  return `
    <div class="ri-activity">
      <div class="ri-activity-title">Last 4 Weeks</div>
      <div class="ri-activity-grid">
        ${cells.join('')}
      </div>
      <div class="ri-activity-legend">
        ${t('relationshipInsights.less')}
        <div class="ri-activity-legend-cell" style="background: var(--color-bg-tertiary)"></div>
        <div class="ri-activity-legend-cell" style="background: ${tokens.activityLevel1}"></div>
        <div class="ri-activity-legend-cell" style="background: ${tokens.activityLevel2}"></div>
        <div class="ri-activity-legend-cell" style="background: ${tokens.activityLevel3}"></div>
        <div class="ri-activity-legend-cell" style="background: var(--persona-primary)"></div>
        ${t('relationshipInsights.more')}
      </div>
    </div>

    <!-- Top insights from activity -->
    ${
      state.data.insights.length > 0
        ? `
      <div class="ri-chart-title" style="margin-top: var(--space-6)">${t('relationshipInsights.basedOnActivity')}</div>
      <div class="ri-insights">
        ${state.data.insights
          .slice(0, 3)
          .map(
            (_insight) => `
          <div class="ri-insight" data-contact-id="${_insight.contactId || ''}">
            <div class="ri-insight-priority" style="background: ${priorityColors[_insight.priority]}"></div>
            <div class="ri-insight-content">
              <div class="ri-insight-title">${escapeHtml(_insight.title)}</div>
              <div class="ri-insight-desc">${escapeHtml(_insight.description)}</div>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `
        : ''
    }
  `;
}

function renderContent(
  state: RelationshipInsightsState,
  priorityColors: PriorityColors,
  tokens: RelationshipInsightsCssTokens
): string {
  if (state.isLoading) {
    return `
      <div class="ri-loading">
        ${ICONS.loader}
        <p class="ri-loading-text">${t('relationshipInsights.analyzing')}</p>
      </div>
    `;
  }

  if (state.error) {
    return `
      <div class="ri-error">
        <p>${escapeHtml(state.error)}</p>
      </div>
    `;
  }

  if (!state.data) {
    return `<div class="ri-empty">${t('relationshipInsights.noData')}</div>`;
  }

  switch (state.activeTab) {
    case 'overview':
      return renderOverviewTab(state);
    case 'insights':
      return renderInsightsTab(state, priorityColors);
    case 'activity':
      return renderActivityTab(state, priorityColors, tokens);
    default:
      return renderOverviewTab(state);
  }
}

export function renderRelationshipInsightsModal(
  state: RelationshipInsightsState,
  priorityColors: PriorityColors,
  tokens: RelationshipInsightsCssTokens
): string {
  return `
    <div class="ri-header">
      <div class="ri-header-row">
        <div class="ri-header-title">
          <span class="ri-icon">${ICONS.chart}</span>
          <div>
            <div class="ri-eyebrow">${t('relationshipInsights.health')}</div>
            <h2 class="ri-title">${t('relationshipInsights.yourPeople')}</h2>
          </div>
        </div>
        <button class="ri-close" aria-label="${t('common.close')}">${ICONS.close}</button>
      </div>
    </div>
    
    <div class="ri-tabs">
      <button class="ri-tab ${state.activeTab === 'overview' ? 'active' : ''}" data-tab="overview">
        ${ICONS.chart} Overview
      </button>
      <button class="ri-tab ${state.activeTab === 'insights' ? 'active' : ''}" data-tab="insights">
        ${ICONS.sparkles} Insights
      </button>
      <button class="ri-tab ${state.activeTab === 'activity' ? 'active' : ''}" data-tab="activity">
        ${ICONS.activity} Activity
      </button>
    </div>
    
    <div class="ri-content">
      ${renderContent(state, priorityColors, tokens)}
    </div>
  `;
}
