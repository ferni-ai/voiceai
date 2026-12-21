/**
 * Digital Twin Views & Formatting Utilities
 *
 * @module ui/digital-twin/views
 */

import { isCustomAgentsUiOn } from '../../config/custom-agents-ui-flag.js';
import { isJournalCaptureOn } from '../../config/journal-capture-flag.js';
import { t } from '../../i18n/index.js';
import type { CustomAgent } from '../../services/custom-agent.service.js';
import { loadCaptureSettings } from '../../services/journal-capture.service.js';
import { DIGITAL_TWIN_ICONS as ICONS } from './icons.js';

function calculateStreak(entries: Array<{ createdAt: string }>): number {
  if (entries.length === 0) return 0;

  const entryDates = entries
    .map((e) => {
      const d = new Date(e.createdAt);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    })
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort((a, b) => b - a);

  if (entryDates.length === 0) return 0;

  const today = new Date();
  const todayNormalized = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  ).getTime();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const yesterday = todayNormalized - oneDayMs;

  const mostRecent = entryDates[0];
  if (mostRecent !== todayNormalized && mostRecent !== yesterday) return 0;

  let streak = 1;
  let currentDate = mostRecent;

  for (let i = 1; i < entryDates.length; i++) {
    const entryDate = entryDates[i];
    if (entryDate === undefined) break;
    if (entryDate === currentDate - oneDayMs) {
      streak++;
      currentDate = entryDate;
    } else {
      break;
    }
  }

  return streak;
}

function formatRelativeDate(date: Date): string {
  const diffMs = Date.now() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 30) {
    const weeks = Math.floor(diffDays / 7);
    return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;
  }
  if (diffDays < 365) {
    const months = Math.floor(diffDays / 30);
    return `${months} ${months === 1 ? 'month' : 'months'} ago`;
  }
  const years = Math.floor(diffDays / 365);
  return `${years} ${years === 1 ? 'year' : 'years'} ago`;
}

function renderOnboarding(heroIllustration: string): string {
  return `
    <div class="digital-twin-onboarding">
      <div class="digital-twin-hero">
        ${heroIllustration}
      </div>
      <h3 class="digital-twin-onboarding__heading">${t('digitalTwin.title')}</h3>
      <p class="digital-twin-onboarding__description">
        A Digital Twin is your personal voice journal. Record your thoughts,
        capture your wisdom, and one day, talk to your past self.
      </p>

      <div class="digital-twin-features">
        <div class="digital-twin-feature">
          <div class="digital-twin-feature__icon">${ICONS.voice}</div>
          <div class="digital-twin-feature__text">
            <h4>${t('digitalTwin.recordTitle')}</h4>
            <p>${t('digitalTwin.recordDescription')}</p>
          </div>
        </div>
        <div class="digital-twin-feature">
          <div class="digital-twin-feature__icon">${ICONS.time}</div>
          <div class="digital-twin-feature__text">
            <h4>${t('digitalTwin.talkTitle')}</h4>
            <p>${t('digitalTwin.talkDescription')}</p>
          </div>
        </div>
        <div class="digital-twin-feature">
          <div class="digital-twin-feature__icon">${ICONS.sparkle}</div>
          <div class="digital-twin-feature__text">
            <h4>${t('digitalTwin.patternsTitle')}</h4>
            <p>${t('digitalTwin.patternsDescription')}</p>
          </div>
        </div>
      </div>

      ${isCustomAgentsUiOn() ? `<button class="digital-twin-create-btn" data-action="create">
        ${ICONS.plus} Create Your Digital Twin
      </button>` : ''}
    </div>
  `;
}

function renderAutoCaptureCard(): string {
  if (!isJournalCaptureOn()) return '';
  const { consentDate, enabled: isEnabled } = loadCaptureSettings();
  if (consentDate == null) {
    return `
      <div class="digital-twin-consent">
        <div class="digital-twin-consent__icon">
          ${ICONS.capture}
        </div>
        <h4>${t('digitalTwin.captureTitle')}</h4>
        <p>
          I can remember the meaningful moments from our conversations -
          breakthroughs, decisions, gratitude - and add them to your journal.
          You're always in control.
        </p>
        <button class="digital-twin-consent__btn" data-action="enable-capture">
          ${ICONS.check}
          Yes, remember what matters
        </button>
        <button class="digital-twin-consent__skip" data-action="skip-capture">
          ${t('common.maybeLater')}
        </button>
      </div>
    `;
  }

  return `
    <div class="digital-twin-capture-card ${isEnabled ? 'digital-twin-capture-card--enabled' : ''}">
      <div class="digital-twin-capture-header">
        <div class="digital-twin-capture-title">
          ${ICONS.capture}
          <h4>${t('digitalTwin.autoCapture')}</h4>
        </div>
        <label class="digital-twin-toggle">
          <input type="checkbox" ${isEnabled ? 'checked' : ''} data-action="toggle-capture" />
          <span class="digital-twin-toggle-track" role="button" tabindex="0"></span>
        </label>
      </div>
      <p class="digital-twin-capture-description">
        ${isEnabled 
          ? "I'm listening for meaningful moments in our conversations and adding them to your journal."
          : "When enabled, I'll capture breakthroughs, decisions, and insights from our chats."
        }
      </p>
    </div>
  `;
}

function renderTwinsList(twins: CustomAgent[]): string {
  const twinCards = twins
    .map((twin) => {
      const journalEntries = twin.memories?.journalEntries ?? [];
      const entryCount = journalEntries.length;
      const streak = calculateStreak(journalEntries);

      const lastEntryDate =
        journalEntries.length > 0
          ? journalEntries.map((e) => new Date(e.createdAt)).sort((a, b) => b.getTime() - a.getTime())[0]
          : null;
      const lastEntry = lastEntryDate ? formatRelativeDate(lastEntryDate) : 'No entries yet';

      const streakBadge =
        streak > 0
          ? `<span class="digital-twin-card__streak" title="${streak} day streak">
             ${ICONS.flame}
             ${streak}
           </span>`
          : '';

      return `
        <button class="digital-twin-card" data-twin-id="${twin.id}">
          <div class="digital-twin-card__avatar">
            ${ICONS.journal}
            ${streakBadge}
          </div>
          <div class="digital-twin-card__info">
            <h4 class="digital-twin-card__name">${twin.displayName || twin.name}</h4>
            <div class="digital-twin-card__meta">
              <span class="digital-twin-card__stat">
                ${ICONS.memories}
                ${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}
              </span>
              <span class="digital-twin-card__stat">
                ${ICONS.calendar}
                ${lastEntry}
              </span>
            </div>
          </div>
          <div class="digital-twin-card__action" role="button" tabindex="0">
            ${ICONS.chevronRight}
          </div>
        </button>
      `;
    })
    .join('');

  return `
    ${renderAutoCaptureCard()}
    <div class="digital-twin-section-header">${t('digitalTwin.yourJournals')}</div>
    <div class="digital-twin-list">
      ${twinCards}
    </div>
    ${isCustomAgentsUiOn() ? `<button class="digital-twin-add-btn" data-action="create">
      ${ICONS.plus} Create Another Journal
    </button>` : ''}
  `;
}

export function renderDigitalTwinContent(
  isLoading: boolean,
  twins: CustomAgent[],
  heroIllustration: string
): string {
  if (isLoading) {
    return `
    <div class="digital-twin-loading">
      <div class="digital-twin-loading__spinner"></div>
      <span>${t('digitalTwin.loading')}</span>
    </div>
  `;
  }
  if (twins.length === 0) return renderOnboarding(heroIllustration);
  return renderTwinsList(twins);
}

export function buildDigitalTwinModalShell(initialContent: string): string {
  return `
    <div class="digital-twin-modal__backdrop"></div>
    <div class="digital-twin-modal__container">
      <header class="digital-twin-modal__header">
        <button class="digital-twin-modal__close" aria-label="${t('accessibility.close')}">
          ${ICONS.close}
        </button>
        <div class="digital-twin-modal__eyebrow">${t('digitalTwin.journey')}</div>
        <h2 class="digital-twin-modal__title" id="digital-twin-title">${t('digitalTwin.voiceJournal')}</h2>
        <p class="digital-twin-modal__subtitle">${t('digitalTwin.captureDescription')}</p>
      </header>
      <div class="digital-twin-modal__content">
        ${initialContent}
      </div>
    </div>
  `;
}
