import { formatCurrency, t } from '../../i18n/index.js';
import { daysUntilLabel, escapeHtml, formatDate, formatDateStr, monthAbbrev } from './helpers.js';
import { ICONS } from './icons.js';
import type { CalendarEvent, Gift, RelationshipCardState } from './types.js';

export function renderGiftsTab(state: RelationshipCardState): string {
  if (state.isLoadingSection) {
    return `<div class="rc-loading">${t('relationshipCard.loadingGiftHistory')}</div>`;
  }

  const givenGifts = state.gifts.filter((g) => g.direction === 'given');
  const receivedGifts = state.gifts.filter((g) => g.direction === 'received');

  if (state.gifts.length === 0) {
    return `
      <div class="rc-empty">
        <div class="rc-empty-icon">${ICONS.gift}</div>
        <div class="rc-empty-title">${t('relationshipCard.noGiftsRecorded')}</div>
        <p class="rc-empty-text">${t('relationshipCard.trackWhatYouGive')}</p>
      </div>
      <button class="rc-add-btn" data-action="add-gift">
        ${ICONS.plus} ${t('relationshipCard.recordAGift')}
      </button>
    `;
  }

  return `
    ${
      givenGifts.length > 0
        ? `
      <div class="rc-section">
        <div class="rc-section-title">${t('relationshipCard.giftsYouveGiven')}</div>
        ${givenGifts.map((gift) => renderGiftItem(gift)).join('')}
      </div>
    `
        : ''
    }

    ${
      receivedGifts.length > 0
        ? `
      <div class="rc-section">
        <div class="rc-section-title">${t('relationshipCard.giftsYouveReceived')}</div>
        ${receivedGifts.map((gift) => renderGiftItem(gift)).join('')}
      </div>
    `
        : ''
    }

    <button class="rc-add-btn" data-action="add-gift">
      ${ICONS.plus} ${t('relationshipCard.recordAGift')}
    </button>
  `;
}

function renderGiftItem(gift: Gift): string {
  const date = new Date(gift.date);
  const reactionLabel = gift.reaction ? t(`relationshipCard.reaction.${gift.reaction}`) : null;

  return `
    <div class="rc-gift-item">
      <div class="rc-gift-direction ${gift.direction}">
        ${gift.direction === 'given' ? ICONS.send : ICONS.gift}
      </div>
      <div class="rc-gift-info">
        <div class="rc-gift-name">${escapeHtml(gift.item)}</div>
        <div class="rc-gift-meta">
          ${escapeHtml(gift.occasion)} · ${formatDate(date)}
          ${gift.price ? ` · ${formatCurrency(gift.price, 'USD')}` : ''}
        </div>
        ${
          reactionLabel && gift.direction === 'given'
            ? `<span class="rc-gift-reaction ${gift.reaction}">${reactionLabel}</span>`
            : ''
        }
      </div>
    </div>
  `;
}

export function renderEventsTab(state: RelationshipCardState): string {
  if (state.isLoadingSection) {
    return `<div class="rc-loading">${t('relationshipCard.loadingEvents')}</div>`;
  }

  const person = state.person!;
  const upcomingEvents = state.events.filter((e) => e.type === 'upcoming');
  const pastEvents = state.events.filter((e) => e.type === 'past');
  const importantDates = person.importantDates || [];

  return `
    <div class="rc-section">
      <div class="rc-section-title">${ICONS.star} ${t('relationshipCard.importantDates')}</div>
      ${
        importantDates.length > 0
          ? importantDates
              .map((d) => {
                const typeLabel = ['birthday', 'anniversary', 'memorial'].includes(d.type)
                  ? t(`relationshipCard.dateTypes.${d.type}`)
                  : d.label || t('relationshipCard.dateTypes.custom');
                return `
            <div class="rc-date-item">
              <div class="rc-date-label">${typeLabel}</div>
              <div class="rc-date-value">${formatDateStr(d.date)}</div>
              ${
                d.daysUntil !== undefined && d.daysUntil >= 0 && d.daysUntil <= 30
                  ? `<span class="rc-date-badge">${daysUntilLabel(d.daysUntil, true)}</span>`
                  : ''
              }
            </div>
          `;
              })
              .join('')
          : `<p class="rc-empty-inline">${t('relationshipCard.noImportantDates')}</p>`
      }
      <button class="rc-add-btn" data-action="manage-dates">
        ${ICONS.edit} ${t(importantDates.length > 0 ? 'relationshipCard.manageDates' : 'relationshipCard.addDates')}
      </button>
    </div>

    ${
      upcomingEvents.length > 0
        ? `
      <div class="rc-section">
        <div class="rc-section-title">${ICONS.calendar} ${t('relationshipCard.upcomingTogether')}</div>
        ${upcomingEvents.map((event) => renderEventItem(event)).join('')}
      </div>
    `
        : ''
    }

    ${
      pastEvents.length > 0
        ? `
      <div class="rc-section">
        <div class="rc-section-title">${t('relationshipCard.pastEvents')}</div>
        ${pastEvents.map((event) => renderEventItem(event)).join('')}
      </div>
    `
        : ''
    }

    ${
      upcomingEvents.length === 0 && pastEvents.length === 0
        ? `
      <div class="rc-empty-inline" style="margin-top: var(--space-4, 1rem);">
        <p>${t('relationshipCard.noCalendarEvents', { name: escapeHtml(person.name) })}</p>
      </div>
    `
        : ''
    }
  `;
}

function renderEventItem(event: CalendarEvent): string {
  const date = new Date(event.date);

  return `
    <div class="rc-event-item">
      <div class="rc-event-date">
        <span class="rc-event-date-month">${monthAbbrev(date)}</span>
        <span class="rc-event-date-day">${date.getDate()}</span>
      </div>
      <div class="rc-event-info">
        <div class="rc-event-title">${escapeHtml(event.title)}</div>
        ${event.location ? `<div class="rc-event-meta">${ICONS.mapPin} ${escapeHtml(event.location)}</div>` : ''}
      </div>
    </div>
  `;
}

export function renderNotesTab(state: RelationshipCardState): string {
  const person = state.person!;

  return `
    ${
      person.howWeMet
        ? `
      <div class="rc-notes-section">
        <div class="rc-notes-label">${ICONS.users} ${t('relationshipCard.howYouMet')}</div>
        <div class="rc-notes-content">${escapeHtml(person.howWeMet)}</div>
      </div>
    `
        : ''
    }

    ${
      person.interests && person.interests.length > 0
        ? `
      <div class="rc-notes-section">
        <div class="rc-notes-label">${ICONS.star} ${t('relationshipCard.theirInterestsLabel')}</div>
        <div class="rc-interests">
          ${person.interests.map((i) => `<span class="rc-interest-tag">${escapeHtml(i)}</span>`).join('')}
        </div>
      </div>
    `
        : ''
    }

    ${
      person.recentTopics && person.recentTopics.length > 0
        ? `
      <div class="rc-notes-section">
        <div class="rc-notes-label">${ICONS.message} ${t('relationshipCard.recentTopics')}</div>
        <div class="rc-interests">
          ${person.recentTopics.map((topic) => `<span class="rc-interest-tag">${escapeHtml(topic)}</span>`).join('')}
        </div>
      </div>
    `
        : ''
    }

    ${
      person.sensitiveTopics && person.sensitiveTopics.length > 0
        ? `
      <div class="rc-notes-section">
        <div class="rc-notes-label">${t('relationshipCard.thingsToAvoid')}</div>
        <div class="rc-interests">
          ${person.sensitiveTopics.map((topic) => `<span class="rc-sensitive-tag">${escapeHtml(topic)}</span>`).join('')}
        </div>
      </div>
    `
        : ''
    }

    ${
      person.notes
        ? `
      <div class="rc-notes-section">
        <div class="rc-notes-label">${ICONS.fileText} ${t('relationshipCard.yourNotes')}</div>
        <div class="rc-notes-content">${escapeHtml(person.notes)}</div>
      </div>
    `
        : ''
    }

    <button class="rc-add-btn" data-action="edit-notes">
      ${ICONS.edit} ${t(person.notes ? 'relationshipCard.editNotes' : 'relationshipCard.addNotes')}
    </button>
  `;
}
