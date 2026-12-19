/**
 * Household Manager Modal Shell & Main View
 *
 * Pure HTML builders and main view renderer (empty state, member list,
 * add-member form, and household settings toggles).
 *
 * @module household-manager/views-main
 */

import { t } from '../../i18n/index.js';
import { HOUSEHOLD_ICONS, ROLE_ICONS, ROLE_LABELS } from './icons.js';
import { householdState } from './state.js';
import type { Household, HouseholdMember } from './types.js';

export interface HouseholdViewHandlers {
  renderContent: () => void;
  onCreateHousehold: () => Promise<void>;
  onAddMember: () => Promise<void>;
  onRemoveMember: (userId: string) => Promise<void>;
  onSettingChange: (setting: keyof Household['settings'], value: boolean) => Promise<void>;
}

function formatRelativeTime(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

export function escapeHtml(str: string): string {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

export function buildModalShellHtml(): string {
  return `
    <div class="household-modal-backdrop"></div>
    <div class="household-modal">
      <header class="household-modal__header">
        <p class="household-modal__eyebrow">${t('household.yourPeople')}</p>
        <h2 id="household-title" class="household-modal__title">${t('household.yourHousehold')}</h2>
        <p class="household-modal__subtitle">${t('household.everyoneWhoTalks')}</p>
        <button class="household-modal__close" aria-label="${t('common.close')}">${HOUSEHOLD_ICONS.close}</button>
      </header>
      <div class="household-modal__content" id="household-content">
        <div class="household-loading">
          <div class="household-spinner"></div>
        </div>
      </div>
      <footer class="household-modal__footer">
        <button class="household-btn household-btn--secondary" data-action="close">${t('household.done')}</button>
      </footer>
    </div>
  `;
}

export function buildLoadingHtml(): string {
  return `
      <div class="household-loading">
        <div class="household-spinner"></div>
      </div>
    `;
}

function renderMember(member: HouseholdMember): string {
  const initial = member.displayName.charAt(0).toUpperCase();
  const lastSeenText = member.lastSeen
    ? `Last here ${formatRelativeTime(new Date(member.lastSeen))}`
    : 'Not enrolled yet';
  const isOwner = member.role === 'owner';

  return `
    <div class="household-member">
      <div class="household-member__avatar">${initial}</div>
      <div class="household-member__info">
        <div class="household-member__name">${escapeHtml(member.displayName)}</div>
        <div class="household-member__meta">
          <span class="household-member__role">
            ${ROLE_ICONS[member.role]} ${ROLE_LABELS[member.role]}
          </span>
          <span>•</span>
          <span>${lastSeenText}</span>
        </div>
      </div>
      <div class="household-member__actions" role="button" tabindex="0">
        ${
          !isOwner
            ? `
          <button
            class="household-member__btn household-member__btn--danger"
            data-action="remove-member"
            data-user-id="${member.userId}"
            aria-label="Remove ${escapeHtml(member.displayName)}"
            title="${t('household.removeFromHousehold')}"
          >
            ${HOUSEHOLD_ICONS.trash}
          </button>
        `
            : ''
        }
      </div>
    </div>
  `;
}

function renderSetting(
  key: keyof Household['settings'],
  label: string,
  description: string
): string {
  const checked = householdState.household?.settings[key] ?? false;

  return `
    <div class="household-setting">
      <div class="household-setting__info">
        <div class="household-setting__label">${label}</div>
        <div class="household-setting__description">${description}</div>
      </div>
      <label class="toggle-switch">
        <input type="checkbox" data-setting="${key}" ${checked ? 'checked' : ''} />
        <span class="toggle-switch__slider" role="button" tabindex="0"></span>
      </label>
    </div>
  `;
}

export function renderMainView(content: HTMLElement, handlers: HouseholdViewHandlers): void {
  const household = householdState.household;
  if (!household) {
    content.innerHTML = `
      <div class="household-empty">
        <div class="household-empty__icon">${HOUSEHOLD_ICONS.users}</div>
        <h3 class="household-empty__title">${t('household.noHouseholdYet')}</h3>
        <p class="household-empty__text">
          When you share this device with family, I can recognize each person's voice and remember everyone individually.
        </p>
        <button class="household-btn household-btn--primary" data-action="show-create">
          ${HOUSEHOLD_ICONS.home}
          <span>${t('household.createHousehold')}</span>
        </button>
      </div>
    `;

    content.querySelector('[data-action="show-create"]')?.addEventListener('click', () => {
      householdState.currentView = 'create';
      handlers.renderContent();
    });
    return;
  }

  const membersHTML =
    household.members.length > 0
      ? household.members.map((member) => renderMember(member)).join('')
      : `<p class="household-add-form__hint" style="text-align: center; padding: var(--space-4);">
          ${t('household.noOneEnrolledYet')}
        </p>`;

  content.innerHTML = `
    <section class="household-modal__section">
      <h3 class="household-modal__section-title">${t('household.familyMembers')}</h3>
      <div class="household-members">
        ${membersHTML}
      </div>
    </section>

    <section class="household-modal__section">
      <h3 class="household-modal__section-title">${t('household.addSomeone')}</h3>
      <div class="household-add-form">
        <div class="household-add-form__row">
          <input
            type="text"
            class="household-add-form__input"
            id="member-name"
            placeholder="${t('placeholders.memberName')}"
            autocomplete="off"
          />
          <select class="household-add-form__select" id="member-role">
            <option value="adult">${t('household.adult')}</option>
            <option value="child">${t('household.child')}</option>
            <option value="guest">${t('household.guest')}</option>
          </select>
        </div>
        <button class="household-btn household-btn--primary" data-action="add-member" style="width: 100%;">
          ${t('household.addToHousehold')}
        </button>
        <p class="household-add-form__hint">
          ${t('household.voiceEnrollmentRequired')}
        </p>
      </div>
    </section>

    <section class="household-modal__section">
      <h3 class="household-modal__section-title">${t('household.howThisWorks')}</h3>
      <div class="household-settings">
        ${renderSetting(
          'autoIdentify',
          t('household.recognizeVoices'),
          t('household.recognizeVoicesDesc')
        )}
        ${renderSetting('guestMode', t('household.welcomeGuests'), t('household.welcomeGuestsDesc'))}
        ${renderSetting(
          'childSafeMode',
          t('household.kidFriendlyMode'),
          t('household.kidFriendlyModeDesc')
        )}
      </div>
    </section>
  `;

  content.querySelectorAll('[data-action="remove-member"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const userId = (e.currentTarget as HTMLElement).dataset.userId;
      const member = householdState.household?.members.find((m) => m.userId === userId);
      if (member) {
        householdState.memberToRemove = member;
        householdState.currentView = 'confirm-remove';
        handlers.renderContent();
      }
    });
  });

  content.querySelector('[data-action="add-member"]')?.addEventListener('click', () => {
    void handlers.onAddMember();
  });

  content.querySelector('#member-name')?.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') {
      void handlers.onAddMember();
    }
  });

  content.querySelectorAll('.toggle-switch input').forEach((input) => {
    input.addEventListener('change', (e) => {
      const setting = (e.target as HTMLInputElement).dataset.setting as keyof Household['settings'];
      const value = (e.target as HTMLInputElement).checked;
      void handlers.onSettingChange(setting, value);
    });
  });
}
