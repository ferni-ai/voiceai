/**
 * HTML renderers and formatting helpers for the Your People relationship hub UI.
 *
 * @module ui/your-people/renderers
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { groupByRelationship } from '../your-people-groups.js';
import { ICONS } from './icons.js';
import type { Person, YourPeopleState } from './types.js';

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

function getStrengthColor(score: number): string {
  if (score >= 70) return 'var(--persona-primary, var(--color-ferni))';
  if (score >= 40) return 'var(--nayan-primary, var(--color-nayan))';
  return 'var(--color-semantic-error, var(--color-error))';
}

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function upcomingLabel(date: NonNullable<Person['upcomingDate']>): string {
  return date.label || t(`yourPeople.dateTypes.${date.type}`, date.type);
}

export function renderHeader(state: YourPeopleState): string {
  return `
    <div class="yp-header">
      <div class="yp-header-top">
        <div class="yp-header-text">
          <div class="yp-eyebrow" id="yp-desc">${t('yourPeople.section')}</div>
          <h2 class="yp-title" id="yp-title">${t('yourPeople.title')}</h2>
        </div>
        <div class="yp-header-actions">
          <button class="yp-action-btn" id="yp-insights-btn" aria-label="${t('accessibility.viewRelationshipInsights')}" title="${t('yourPeople.insights')}">${ICONS.chart}</button>
          <button class="yp-close" aria-label="${t('accessibility.close')}">${ICONS.close}</button>
        </div>
      </div>
      
      <div class="yp-search">
        <span class="yp-search-icon">${ICONS.search}</span>
        <input
          type="search"
          class="yp-search-input"
          placeholder="${t('yourPeople.searchPlaceholder')}"
          value="${escapeHtml(state.searchQuery)}"
          aria-label="${t('accessibility.searchContacts')}"
          autocomplete="off"
        />
      </div>

      <div class="yp-filters">
        <button class="yp-filter ${state.activeFilter === 'all' ? 'active' : ''}" data-filter="all">
          ${t('yourPeople.filterAll')}
        </button>
        <button class="yp-filter ${state.activeFilter === 'attention' ? 'active' : ''}" data-filter="attention">
          ${t('yourPeople.filterAttention')}
        </button>
        <button class="yp-filter ${state.activeFilter === 'recent' ? 'active' : ''}" data-filter="recent">
          ${t('yourPeople.filterRecent')}
        </button>
      </div>
    </div>
  `;
}

export function renderNudges(state: YourPeopleState): string {
  let filteredNudges = state.nudges;
  if (state.searchQuery) {
    const query = state.searchQuery.toLowerCase();
    filteredNudges = filteredNudges.filter(
      (nudge) =>
        nudge.contactName.toLowerCase().includes(query) ||
        nudge.reason.toLowerCase().includes(query)
    );
  }

  const visibleNudges = filteredNudges.slice(0, 3);
  if (visibleNudges.length === 0) return '';

  return `
    <div class="yp-nudges">
      <div class="yp-nudges-header">
        ${ICONS.sparkles} ${t('yourPeople.ferniSuggests')}
      </div>
      ${visibleNudges
        .map(
          (nudge) => `
        <div class="yp-nudge" data-contact-id="${nudge.contactId}" role="button" tabindex="0">
          <div class="yp-nudge-avatar" aria-hidden="true">${getInitials(nudge.contactName)}</div>
          <div class="yp-nudge-content">
            <div class="yp-nudge-name">${escapeHtml(nudge.contactName)}</div>
            <div class="yp-nudge-reason">${escapeHtml(nudge.reason)}</div>
          </div>
          ${nudge.priority === 'high' ? `<span class="yp-nudge-badge high">${t('yourPeople.badgeSoon')}</span>` : ''}
          ${nudge.priority === 'medium' ? `<span class="yp-nudge-badge medium">${t('yourPeople.badgeCheckIn')}</span>` : ''}
          <span class="yp-nudge-arrow" aria-hidden="true">${ICONS.chevronRight}</span>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

function renderPersonItem(person: Person): string {
  const initials = getInitials(person.name);
  const strengthColor =
    typeof person.strengthScore === 'number'
      ? getStrengthColor(person.strengthScore)
      : 'var(--color-border, transparent)'; // unscored: neutral, never an invented 50

  const relationship = person.relationship
    ? t(`addPerson.relationships.${person.relationship.toLowerCase()}`, person.relationship)
    : t('yourPeople.contact');
  const lastContactText =
    person.daysSinceContact !== undefined
      ? person.daysSinceContact === 0
        ? t('common.today')
        : person.daysSinceContact === 1
          ? t('common.yesterday')
          : t('yourPeople.daysAgo', { count: person.daysSinceContact })
      : '';

  const trendIcon =
    person.strengthTrend === 'growing'
      ? ICONS.trendUp
      : person.strengthTrend === 'fading'
        ? ICONS.trendDown
        : '';

  return `
    <div class="yp-person" data-contact-id="${person.contactId}" role="button" tabindex="0">
      <div class="yp-person-avatar" aria-hidden="true">${initials}</div>
      <div class="yp-person-info">
        <div class="yp-person-name">
          ${escapeHtml(person.name)}
          ${trendIcon ? `<span class="yp-person-trend ${person.strengthTrend}" aria-hidden="true">${trendIcon}</span>` : ''}
        </div>
        <div class="yp-person-meta">
          <span>${relationship}</span>
          ${lastContactText ? `<span>${lastContactText}</span>` : ''}
          ${
            person.upcomingDate
              ? `
            <span class="yp-person-upcoming">
              ${ICONS.calendar}
              ${tp('yourPeople.upcomingShort', person.upcomingDate.daysUntil, { label: upcomingLabel(person.upcomingDate) })}
            </span>
          `
              : ''
          }
        </div>
      </div>
      <span class="yp-person-strength" style="background: ${strengthColor};" aria-hidden="true"></span>
      <span class="yp-person-arrow" aria-hidden="true">${ICONS.chevronRight}</span>
    </div>
  `;
}

export function renderPeopleList(state: YourPeopleState): string {
  let filteredPeople = state.people;

  if (state.searchQuery) {
    const query = state.searchQuery.toLowerCase();
    filteredPeople = filteredPeople.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        (p.email?.toLowerCase().includes(query) ?? false) ||
        (p.phone?.includes(query) ?? false) ||
        (p.relationship?.toLowerCase().includes(query) ?? false) ||
        (p.notes?.toLowerCase().includes(query) ?? false)
    );
  }

  if (state.activeFilter === 'attention') {
    filteredPeople = filteredPeople.filter(
      (p) => p.needsAttention || (p.daysSinceContact !== undefined && p.daysSinceContact > 14)
    );
  } else if (state.activeFilter === 'recent') {
    filteredPeople = filteredPeople
      .filter((p) => p.lastInteraction)
      .sort((a, b) => {
        const aDate = a.lastInteraction ? new Date(a.lastInteraction).getTime() : 0;
        const bDate = b.lastInteraction ? new Date(b.lastInteraction).getTime() : 0;
        return bDate - aDate;
      })
      .slice(0, 10);
  }

  if (filteredPeople.length === 0) {
    if (state.searchQuery) {
      return `
        <div class="yp-section">
          <div class="yp-empty">
            <p class="yp-empty-text">${t('yourPeople.noSearchResults', { query: escapeHtml(state.searchQuery) })}</p>
          </div>
        </div>
      `;
    }

    if (state.people.length === 0) {
      return `
        <div class="yp-section">
          <div class="yp-empty">
            <div class="yp-empty-icon">${ICONS.users}</div>
            <div class="yp-empty-title">${t('yourPeople.emptyTitle')}</div>
            <p class="yp-empty-text">${t('yourPeople.emptyDescription')}</p>
          </div>
          <button class="yp-add-btn" data-action="add-person">
            ${ICONS.plus} ${t('yourPeople.addSomeone')}
          </button>
          <button class="yp-add-btn yp-import-btn" data-action="import-contacts" style="margin-top: var(--space-2);">
            ${ICONS.upload} ${t('yourPeople.importFromGoogleCsv')}
          </button>
        </div>
      `;
    }

    return `
      <div class="yp-section">
        <div class="yp-empty">
          <p class="yp-empty-text">${t('yourPeople.noMatchFilter')}</p>
        </div>
      </div>
    `;
  }

  const grouped = groupByRelationship(filteredPeople);

  let html = '';
  for (const [groupName, people] of grouped) {
    html += `
      <div class="yp-section">
        <div class="yp-section-title">${groupName}</div>
        ${people.map((person) => renderPersonItem(person)).join('')}
      </div>
    `;
  }

  html += `
    <div class="yp-section yp-action-buttons">
      <button class="yp-add-btn" data-action="add-person">
        ${ICONS.plus} ${t('yourPeople.addSomeone')}
      </button>
      <button class="yp-add-btn yp-secondary-btn" data-action="import-contacts">
        ${ICONS.upload} ${t('yourPeople.importContacts')}
      </button>
    </div>
  `;

  return html;
}

export function renderLoading(): string {
  return `<div class="yp-loading">${t('yourPeople.loading')}</div>`;
}

export function renderError(error: string | null): string {
  return `
    <div class="yp-error">
      <div class="yp-error-icon">${ICONS.alertCircle}</div>
      <div class="yp-error-message">${escapeHtml(error ?? t('common.error'))}</div>
      <button class="yp-error-retry">${t('common.retry')}</button>
    </div>
  `;
}
