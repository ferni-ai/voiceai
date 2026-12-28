/**
 * Group Coaching View HTML Builders
 *
 * Pure markup renderers for loading, session list, session type picker,
 * session detail, and error views.
 *
 * @module group-coaching/views
 */

import { t } from '../../i18n/index.js';
import { getSessionTypes, ICONS } from './icons.js';
import type { GroupSession } from './types.js';

export function buildLoadingHtml(): string {
  return `
      <header class="group-coaching__header">
        <div class="group-coaching__icon">${ICONS.users}</div>
        <h2 class="group-coaching__title">${t('groupCoaching.title')}</h2>
        <button class="group-coaching__close" aria-label="${t('common.close')}">${ICONS.close}</button>
      </header>
      <div class="group-coaching__loading">
        <div class="group-coaching__spinner"></div>
        <p>${t('common.loading')}</p>
      </div>
    `;
}

export function buildListHtml(sessions: GroupSession[]): string {
  const activeSessions = sessions.filter((s) => s.status !== 'ended');
  const sessionsList =
    activeSessions.length > 0
      ? activeSessions
          .map(
            (session) => `
          <div class="group-coaching__session" data-session-id="${session.id}">
            <div class="group-coaching__session-icon">${getSessionTypes().find((item) => item.id === session.type)?.icon || ICONS.users}</div>
            <div class="group-coaching__session-info">
              <span class="group-coaching__session-type">${getSessionTypes().find((item) => item.id === session.type)?.name || session.type}</span>
              <span class="group-coaching__session-status">${t(`groupCoaching.status.${session.status}`)} • ${session.participants.length} ${t('groupCoaching.participantsLabel')}</span>
            </div>
            <button class="group-coaching__session-join" data-session-id="${session.id}">
              ${session.status === 'waiting' ? t('groupCoaching.buttons.start') : t('groupCoaching.buttons.join')}
            </button>
          </div>
        `
          )
          .join('')
      : `<div class="group-coaching__empty">
          <p>${t('groupCoaching.empty.title')}</p>
          <p class="group-coaching__empty-hint">${t('groupCoaching.empty.hint')}</p>
        </div>`;

  return `
      <header class="group-coaching__header">
        <div class="group-coaching__icon">${ICONS.users}</div>
        <h2 class="group-coaching__title">${t('groupCoaching.title')}</h2>
        <button class="group-coaching__close" aria-label="${t('common.close')}">${ICONS.close}</button>
      </header>

      <div class="group-coaching__content">
        <div class="group-coaching__actions" role="button" tabindex="0">
          <button class="group-coaching__create-btn" data-action="create">
            ${ICONS.plus}
            <span>${t('groupCoaching.newSession')}</span>
          </button>
          <button class="group-coaching__join-btn" data-action="join-link">
            ${ICONS.link}
            <span>${t('groupCoaching.joinWithLink')}</span>
          </button>
        </div>

        <div class="group-coaching__sessions">
          <h3>${t('groupCoaching.yourSessions')}</h3>
          ${sessionsList}
        </div>
      </div>
    `;
}

export function buildCreateHtml(): string {
  const typeOptions = getSessionTypes()
    .map(
      (type) => `
      <button class="group-coaching__type" data-type="${type.id}">
        <div class="group-coaching__type-icon">${type.icon}</div>
        <div class="group-coaching__type-info">
          <span class="group-coaching__type-name">${type.name}</span>
          <span class="group-coaching__type-desc">${type.description}</span>
        </div>
        <span class="group-coaching__type-max">${t('groupCoaching.upTo', { count: type.maxParticipants })}</span>
      </button>
    `
    )
    .join('');

  return `
      <header class="group-coaching__header">
        <button aria-label="${t('accessibility.goBack')}" class="group-coaching__back" data-action="back">←</button>
        <h2 class="group-coaching__title">${t('groupCoaching.newSession')}</h2>
        <button class="group-coaching__close" aria-label="${t('common.close')}">${ICONS.close}</button>
      </header>

      <div class="group-coaching__content">
        <div class="group-coaching__create-intro">
          <p>${t('groupCoaching.chooseType')}</p>
        </div>

        <div class="group-coaching__types">
          ${typeOptions}
        </div>
      </div>
    `;
}

export function buildSessionHtml(session: GroupSession, joinLink?: string): string {
  const typeInfo = getSessionTypes().find((item) => item.id === session.type);
  const participantsList = session.participants
    .map(
      (p) => `
      <div class="group-coaching__participant ${p.isActive ? 'group-coaching__participant--active' : ''}">
        <span class="group-coaching__participant-name">${p.displayName}</span>
        <span class="group-coaching__participant-role">${t(`groupCoaching.roles.${p.role}`)}</span>
      </div>
    `
    )
    .join('');

  return `
      <header class="group-coaching__header">
        <button aria-label="${t('accessibility.goBack')}" class="group-coaching__back" data-action="back">←</button>
        <h2 class="group-coaching__title">${typeInfo?.name || t('groupCoaching.session')}</h2>
        <button class="group-coaching__close" aria-label="${t('common.close')}">${ICONS.close}</button>
      </header>

      <div class="group-coaching__content">
        <div class="group-coaching__session-header">
          <div class="group-coaching__session-icon-lg">${typeInfo?.icon || ICONS.users}</div>
          <div class="group-coaching__session-meta">
            <span class="group-coaching__session-status-badge group-coaching__session-status-badge--${session.status}">
              ${t(`groupCoaching.status.${session.status}`)}
            </span>
            <span class="group-coaching__session-id">${t('groupCoaching.sessionId', { id: session.id.slice(-8) })}</span>
          </div>
        </div>

        ${
          joinLink
            ? `
          <div class="group-coaching__invite">
            <h3>${t('groupCoaching.inviteLink')}</h3>
            <div class="group-coaching__invite-link">
              <input type="text" value="${joinLink}" readonly>
              <button aria-label="${t('accessibility.copy')}" class="group-coaching__copy-btn" data-action="copy" data-link="${joinLink}">
                ${ICONS.copy}
              </button>
            </div>
          </div>
        `
            : ''
        }

        <div class="group-coaching__participants">
          <h3>${t('groupCoaching.participantsLabel')} (${session.participants.length})</h3>
          ${participantsList}
        </div>

        <div class="group-coaching__session-actions" role="button" tabindex="0">
          ${
            session.status === 'waiting'
              ? `
            <button class="group-coaching__start-btn" data-action="start" data-session-id="${session.id}">
              ${ICONS.play}
              <span>${t('groupCoaching.startSession')}</span>
            </button>
          `
              : ''
          }
        </div>
      </div>
    `;
}

export function buildErrorHtml(message: string): string {
  return `
      <header class="group-coaching__header">
        <div class="group-coaching__icon">${ICONS.users}</div>
        <h2 class="group-coaching__title">${t('groupCoaching.title')}</h2>
        <button class="group-coaching__close" aria-label="${t('common.close')}">${ICONS.close}</button>
      </header>
      <div class="group-coaching__error">
        <p>${message}</p>
        <button class="group-coaching__retry">${t('common.tryAgain')}</button>
      </div>
    `;
}
