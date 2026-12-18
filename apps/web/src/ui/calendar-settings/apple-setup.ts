/**
 * Calendar Settings Apple Calendar Setup Flow
 *
 * Renders the app-specific password onboarding form and handles submission.
 *
 * @module calendar-settings/apple-setup
 */

import { t } from '../../i18n/index.js';
import { apiPost } from '../../utils/api.js';
import { ICONS } from './icons.js';
import { getCalendarAccountId } from './types.js';

export interface AppleSetupHandlers {
  onBack: () => void;
  onClose: () => void;
  onConnected: () => Promise<void>;
}

function showAppleError(wrapper: HTMLElement, message: string): void {
  const form = wrapper.querySelector('#apple-connect-form');
  if (!form) return;

  form.querySelector('.calendar-settings__error-message')?.remove();

  const errorDiv = document.createElement('div');
  errorDiv.className = 'calendar-settings__error-message';
  errorDiv.textContent = message;
  form.insertBefore(errorDiv, form.querySelector('.calendar-settings__apple-actions'));
}

async function submitAppleCredentials(
  wrapper: HTMLElement,
  form: HTMLFormElement,
  onConnected: () => Promise<void>
): Promise<void> {
  const formData = new FormData(form);
  const appleId = formData.get('appleId') as string;
  const appPassword = formData.get('appPassword') as string;

  if (!appleId || !appPassword) return;

  const submitBtn = form.querySelector<HTMLButtonElement>('#apple-connect-btn');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = t('calendar.connecting');
  }

  try {
    const response = await apiPost('/calendar/apple/connect', {
      user_id: getCalendarAccountId(),
      apple_id: appleId,
      app_password: appPassword,
    });

    if (response.ok) {
      await onConnected();
    } else {
      showAppleError(wrapper, response.error || t('calendarSettings.appleConnectFailed'));
    }
  } catch {
    showAppleError(wrapper, t('calendarSettings.appleConnectFailedRetry'));
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = t('common.connect');
    }
  }
}

export function renderAppleSetupModal(wrapper: HTMLElement, handlers: AppleSetupHandlers): void {
  wrapper.innerHTML = `
    <header class="calendar-settings__header">
      <button class="calendar-settings__back" aria-label="${t('accessibility.back')}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="20" height="20">
          <path d="m15 18-6-6 6-6"/>
        </svg>
      </button>
      <h2 class="calendar-settings__title">${t('calendarSettings.connectAppleCalendar')}</h2>
      <button class="calendar-settings__close" aria-label="${t('common.close')}">
        ${ICONS.close}
      </button>
    </header>
    <div class="calendar-settings__content">
      <div class="calendar-settings__apple-setup">
        <div class="calendar-settings__apple-steps">
          <h3>${t('calendarSettings.howToConnect')}</h3>
          <ol>
            <li>
              ${t('calendarSettings.stepGoToSite', { link: '<a href="https://appleid.apple.com/account/manage" target="_blank" rel="noopener noreferrer">appleid.apple.com</a>' })}
            </li>
            <li>${t('calendarSettings.signInAppleId')}</li>
            <li>${t('calendarSettings.stepNavigate', { security: `<strong>${t('calendarSettings.signInSecurity')}</strong>`, passwords: `<strong>${t('calendarSettings.appSpecificPasswords')}</strong>` })}</li>
            <li>${t('calendarSettings.stepClickPlus', { plus: '<strong>+</strong>' })}</li>
            <li>${t('calendarSettings.stepNameIt', { name: '<strong>"Ferni Calendar"</strong>' })}</li>
            <li>${t('calendarSettings.copyPassword')}</li>
          </ol>
        </div>

        <form class="calendar-settings__apple-form" id="apple-connect-form">
          <div class="calendar-settings__form-group">
            <label for="apple-id">${t('calendarSettings.appleIdEmail')}</label>
            <input
              type="email"
              id="apple-id"
              name="appleId"
              placeholder="${t('forms.appleIdPlaceholder')}"
              required
              autocomplete="email"
            />
          </div>
          <div class="calendar-settings__form-group">
            <label for="apple-password">${t('calendarSettings.appSpecificPassword')}</label>
            <input
              type="password"
              id="apple-password"
              name="appPassword"
              placeholder="${t('forms.appPasswordPlaceholder')}"
              required
              autocomplete="off"
            />
            <small>${t('calendarSettings.passwordWarning')}</small>
          </div>
          <div class="calendar-settings__apple-actions" role="button" tabindex="0">
            <button type="button" class="calendar-settings__btn calendar-settings__btn--secondary" data-action="cancel-apple">
              ${t('calendarSettings.cancel')}
            </button>
            <button type="submit" class="calendar-settings__btn calendar-settings__btn--primary" id="apple-connect-btn">
              ${t('calendarSettings.connect')}
            </button>
          </div>
        </form>
      </div>
    </div>
  `;

  wrapper.querySelector('.calendar-settings__back')?.addEventListener('click', handlers.onBack);
  wrapper
    .querySelector('[data-action="cancel-apple"]')
    ?.addEventListener('click', handlers.onBack);
  wrapper.querySelector('.calendar-settings__close')?.addEventListener('click', handlers.onClose);

  const form = wrapper.querySelector<HTMLFormElement>('#apple-connect-form');
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    void submitAppleCredentials(wrapper, form, handlers.onConnected);
  });
}
