import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { escapeHtml, getInitials, getNoticeIcon, getStrengthColor } from './helpers.js';
import { ICONS } from './icons.js';
import type { RelationshipCardState } from './types.js';

export function renderHeader(state: RelationshipCardState): string {
  const person = state.person!;
  const initials = getInitials(person.name);
  const strengthPercent = person.strengthScore ?? 0;
  const strengthColor = getStrengthColor(strengthPercent);
  const trendIcon =
    person.strengthTrend === 'growing'
      ? ICONS.trendUp
      : person.strengthTrend === 'fading'
        ? ICONS.trendDown
        : ICONS.minus;
  const trendLabel = t(`relationshipCard.trend.${person.strengthTrend || 'stable'}`);

  const lastContactText =
    person.daysSinceContact !== undefined
      ? person.daysSinceContact === 0
        ? t('relationshipCard.connectedToday')
        : person.daysSinceContact === 1
          ? t('relationshipCard.lastConnectedYesterday')
          : tp('relationshipCard.lastConnected', person.daysSinceContact)
      : '';

  return `
    <div class="rc-header">
      <button class="rc-close" aria-label="${t('accessibility.close')}">${ICONS.close}</button>

      <div class="rc-person">
        <label class="rc-avatar" for="rc-avatar-input" title="${t('relationshipCard.clickToChangePhoto')}">
          ${
            person.photo
              ? `<img src="${escapeHtml(person.photo)}" alt="${escapeHtml(person.name)}">`
              : initials
          }
          <div class="rc-avatar-overlay">${ICONS.camera}</div>
        </label>
        <input type="file" id="rc-avatar-input" class="rc-avatar-input" accept="image/*">
        <div class="rc-info">
          <h2 class="rc-name">${escapeHtml(person.name)}</h2>
          <div class="rc-relationship-type">${person.relationship ? t(`addPerson.relationships.${person.relationship.toLowerCase()}`, person.relationship) : t('relationshipCard.contact')}</div>
          ${
            typeof person.strengthScore !== 'number'
              ? `<div class="rc-strength rc-strength-empty">${t('relationshipCard.strengthNotEnough')}</div>`
              : `
          <div class="rc-strength">
            <div class="rc-strength-bar">
              <div class="rc-strength-fill" style="width: ${strengthPercent}%; background: ${strengthColor};"></div>
            </div>
            <span class="rc-strength-label">
              <span class="rc-strength-trend ${person.strengthTrend || 'stable'}">${trendIcon}</span>
              ${trendLabel}
            </span>
          </div>`
          }

          ${lastContactText ? `<div class="rc-last-contact">${lastContactText}</div>` : ''}
        </div>
      </div>

      <div class="rc-quick-actions">
        ${person.phone ? `<button class="rc-quick-action" data-action="call">${ICONS.phone} ${t('relationshipCard.call')}</button>` : ''}
        ${person.phone ? `<button class="rc-quick-action" data-action="text">${ICONS.message} ${t('relationshipCard.text')}</button>` : ''}
        ${person.email ? `<button class="rc-quick-action" data-action="email">${ICONS.mail} ${t('relationshipCard.email')}</button>` : ''}
        <button class="rc-quick-action" data-action="record">${ICONS.plus} ${t('relationshipCard.logMoment')}</button>
        <button class="rc-quick-action" data-action="edit">${ICONS.edit} ${t('common.edit')}</button>
      </div>
    </div>
  `;
}

export function renderNotices(state: RelationshipCardState): string {
  if (state.notices.length === 0) return '';

  return `
    <div class="rc-notices">
      <div class="rc-notices-header">
        ${ICONS.sparkles} ${t('relationshipCard.ferniNotices')}
      </div>
      ${state.notices
        .map(
          (notice) => `
        <div class="rc-notice">
          <div class="rc-notice-icon">${getNoticeIcon(notice.type)}</div>
          <div class="rc-notice-content">
            ${escapeHtml(notice.message)}
            ${
              notice.actionLabel
                ? `
              <button class="rc-notice-action" data-notice-action="${notice.actionType}">${notice.actionLabel}</button>
            `
                : ''
            }
          </div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

export function renderTabs(state: RelationshipCardState): string {
  const tabs = [
    { id: 'overview', label: t('relationshipCard.overview'), icon: ICONS.heart },
    { id: 'timeline', label: t('relationshipCard.timeline'), icon: ICONS.clock },
    { id: 'gifts', label: t('relationshipCard.gifts'), icon: ICONS.gift },
    { id: 'events', label: t('relationshipCard.events'), icon: ICONS.calendar },
    { id: 'notes', label: t('relationshipCard.notes'), icon: ICONS.fileText },
  ];

  return `
    <div class="rc-tabs">
      ${tabs
        .map(
          (tab) => `
        <button class="rc-tab ${state.activeTab === tab.id ? 'active' : ''}" data-tab="${tab.id}">
          ${tab.icon}
          ${tab.label}
        </button>
      `
        )
        .join('')}
    </div>
  `;
}
