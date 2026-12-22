/**
 * Household Manager Create & Confirm-Remove Dialog Views
 *
 * Renders the create-household form and member removal confirmation view.
 *
 * @module household-manager/views-dialogs
 */

import { DURATION } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { HOUSEHOLD_ICONS } from './icons.js';
import { householdState, trackedTimeout } from './state.js';
import { escapeHtml, type HouseholdViewHandlers } from './views-main.js';

export function renderCreateForm(content: HTMLElement, handlers: HouseholdViewHandlers): void {
  content.innerHTML = `
    <div class="household-create-form">
      <h3 class="household-create-form__title">${t('household.nameYourHousehold')}</h3>
      <p class="household-create-form__subtitle">
        ${t('household.helpsKeepConversations')}
      </p>
      <div class="household-create-form__input-group">
        <label class="household-create-form__label" for="household-name">${t('household.householdName')}</label>
        <input
          type="text"
          class="household-create-form__input"
          id="household-name"
          placeholder="${t('placeholders.householdName')}"
          autocomplete="off"
          autofocus
        />
      </div>
      <div class="household-create-form__actions" role="button" tabindex="0">
        <button class="household-btn household-btn--secondary household-btn--flex" data-action="cancel-create">
          ${t('household.maybeLater')}
        </button>
        <button class="household-btn household-btn--primary household-btn--flex" data-action="confirm-create">
          ${t('household.create')}
        </button>
      </div>
    </div>
  `;

  trackedTimeout(() => {
    (document.getElementById('household-name') as HTMLInputElement)?.focus();
  }, DURATION.FAST);

  content.querySelector('[data-action="cancel-create"]')?.addEventListener('click', () => {
    householdState.currentView = 'main';
    handlers.renderContent();
  });

  content.querySelector('[data-action="confirm-create"]')?.addEventListener('click', () => {
    void handlers.onCreateHousehold();
  });

  content.querySelector('#household-name')?.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') {
      void handlers.onCreateHousehold();
    }
  });
}

export function renderConfirmRemove(content: HTMLElement, handlers: HouseholdViewHandlers): void {
  const memberToRemove = householdState.memberToRemove;
  if (!memberToRemove) {
    householdState.currentView = 'main';
    handlers.renderContent();
    return;
  }

  content.innerHTML = `
    <div class="household-confirm">
      <div class="household-confirm__icon">${HOUSEHOLD_ICONS.alertCircle}</div>
      <h3 class="household-confirm__title">${t('household.removeFromHousehold', { name: escapeHtml(memberToRemove.displayName) })}</h3>
      <p class="household-confirm__message">
        ${t('household.removeConfirmMessage', { name: escapeHtml(memberToRemove.displayName) })}
      </p>
      <div class="household-confirm__actions" role="button" tabindex="0">
        <button class="household-btn household-btn--secondary household-btn--flex" data-action="cancel-remove">
          ${t('household.keepThem')}
        </button>
        <button class="household-btn household-btn--danger household-btn--flex" data-action="confirm-remove">
          ${t('household.remove')}
        </button>
      </div>
    </div>
  `;

  content.querySelector('[data-action="cancel-remove"]')?.addEventListener('click', () => {
    householdState.memberToRemove = null;
    householdState.currentView = 'main';
    handlers.renderContent();
  });

  content.querySelector('[data-action="confirm-remove"]')?.addEventListener('click', () => {
    if (householdState.memberToRemove) {
      void handlers.onRemoveMember(householdState.memberToRemove.userId);
    }
  });
}
