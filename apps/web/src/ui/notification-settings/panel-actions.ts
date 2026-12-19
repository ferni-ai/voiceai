/**
 * Notification Settings Panel DOM & Event Helpers
 *
 * Modal container creation, event delegation, dependent-section toggling,
 * and the reschedule choice dialog.
 *
 * @module notification-settings/panel-actions
 */

import { t } from '../../i18n/index.js';
import type { OutreachPreferences } from '../../services/outreach.service.js';
import type { NotificationPreferences } from '../../services/push-notifications.service.js';
import { asModalDialog } from '../../utils/accessibility.js';
import { bindEmailSwitch, type EmailSwitch } from '../email-checkins-switch.js';
import type { NotificationSettingsTab, RescheduleOption } from './types.js';

interface PanelEventHandlers {
  onClose: () => void;
  onSwitchTab: (tab: NotificationSettingsTab) => void;
  onPrefChange: (input: HTMLInputElement) => void;
  onOutreachChange: (input: HTMLInputElement) => void;
  onSave: () => void;
  onOpenContactTexts: () => void;
  onReschedule: (id: string) => void;
  onCancelOutreach: (id: string) => void;
}

export function createNotificationPanel(onHide: () => void): HTMLElement {
  const panel = document.createElement('div');
  panel.className = 'notif-settings';
  asModalDialog(
    panel,
    { label: t('notificationSettings.title') },
    () => panel.classList.contains('notif-settings--visible'),
    onHide
  );

  panel.addEventListener('click', (e) => {
    if (e.target === panel) onHide();
  });

  document.body.appendChild(panel);
  return panel;
}

export function updateDependentSections(panel: HTMLElement, enabled: boolean): void {
  const dependentGroups = panel.querySelectorAll('[data-requires="enabled"]');
  dependentGroups.forEach((group) => {
    if (enabled) {
      group.classList.remove('notif-settings__group--disabled');
      group.querySelectorAll('input').forEach((input) => {
        input.disabled = false;
      });
    } else {
      group.classList.add('notif-settings__group--disabled');
      group.querySelectorAll('input').forEach((input) => {
        input.disabled = true;
      });
    }
  });
}

export function bindNotificationPanelEvents(
  panel: HTMLElement,
  email: EmailSwitch,
  handlers: PanelEventHandlers
): void {
  panel.querySelector('.notif-settings__close')?.addEventListener('click', handlers.onClose);

  panel.querySelectorAll('.notif-settings__tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const tabId = (tab as HTMLElement).dataset.tab as NotificationSettingsTab;
      handlers.onSwitchTab(tabId);
    });
  });

  // Each toggle is a real checkbox: make it the switch, named by its row's label
  panel.querySelectorAll<HTMLInputElement>('.notif-settings__toggle input').forEach((input) => {
    input.setAttribute('role', 'switch');
    const row = input.closest('.notif-settings__capability-row, .notif-settings__row');
    const label = row?.querySelector('.notif-settings__label');
    if (label?.textContent) input.setAttribute('aria-label', label.textContent.trim());
  });

  panel.querySelectorAll('[data-pref]').forEach((input) => {
    input.addEventListener('change', () => handlers.onPrefChange(input as HTMLInputElement));
  });

  panel.querySelectorAll('[data-outreach]').forEach((input) => {
    input.addEventListener('change', () => handlers.onOutreachChange(input as HTMLInputElement));
  });
  bindEmailSwitch(panel, email);

  panel.querySelector('[data-action="cancel"]')?.addEventListener('click', handlers.onClose);
  panel.querySelector('[data-action="save"]')?.addEventListener('click', handlers.onSave);
  panel
    .querySelector('[data-action="open-contact-texts"]')
    ?.addEventListener('click', handlers.onOpenContactTexts);

  panel.querySelectorAll('[data-action="reschedule"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = (btn as HTMLElement).dataset.id;
      if (id) handlers.onReschedule(id);
    });
  });

  panel.querySelectorAll('[data-action="cancel"]').forEach((btn) => {
    if ((btn as HTMLElement).dataset.id) {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.id;
        if (id) handlers.onCancelOutreach(id);
      });
    }
  });
}

export function showRescheduleDialog(
  options: RescheduleOption[],
  scheduleTimeout: (fn: () => void, ms: number) => void
): Promise<string | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'notif-settings__dialog-overlay';

    const now = new Date();
    const optionsHtml = options
      .map((opt) => {
        let targetTime: Date;
        if (opt.offset) {
          targetTime = new Date(now.getTime() + opt.offset);
        } else if (opt.time) {
          targetTime = new Date(now);
          targetTime.setDate(targetTime.getDate() + 1);
          const timeParts = opt.time.split(':').map(Number);
          const h = timeParts[0] ?? 8;
          const m = timeParts[1] ?? 0;
          targetTime.setHours(h, m, 0, 0);
        } else {
          targetTime = now;
        }

        return `
          <button class="notif-settings__dialog-option" data-time="${targetTime.toISOString()}">
            ${opt.label}
          </button>
        `;
      })
      .join('');

    overlay.innerHTML = `
        <div class="notif-settings__dialog">
          <h3>${t('notificationSettings.rescheduleCheckin')}</h3>
          <div class="notif-settings__dialog-options">
            ${optionsHtml}
          </div>
          <button class="notif-settings__dialog-cancel">${t('notificationSettings.cancel')}</button>
        </div>
      `;

    const close = (result: string | null) => {
      overlay.classList.remove('notif-settings__dialog-overlay--visible');
      scheduleTimeout(() => overlay.remove(), 200);
      resolve(result);
    };

    overlay
      .querySelector('.notif-settings__dialog-cancel')
      ?.addEventListener('click', () => close(null));
    overlay.querySelectorAll('.notif-settings__dialog-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        const time = (btn as HTMLElement).dataset.time;
        close(time ? time : null);
      });
    });

    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('notif-settings__dialog-overlay--visible'));
  });
}

export function syncQuietHoursInputs(panel: HTMLElement | null, start: string, end: string): void {
  const startInput = panel?.querySelector<HTMLInputElement>('#quiet-start');
  const endInput = panel?.querySelector<HTMLInputElement>('#quiet-end');
  if (startInput) startInput.value = start;
  if (endInput) endInput.value = end;
}

export function applyPrefInputChange(
  localPrefs: NotificationPreferences,
  input: HTMLInputElement
): { quietHoursEdited: boolean; enabledChanged: boolean } {
  const pref = input.dataset.pref as keyof NotificationPreferences;
  if (input.type === 'checkbox') {
    (localPrefs as unknown as Record<string, unknown>)[pref] = input.checked;
    return { quietHoursEdited: false, enabledChanged: pref === 'enabled' };
  }
  (localPrefs as unknown as Record<string, unknown>)[pref] = input.value;
  return {
    quietHoursEdited: pref === 'quietHoursStart' || pref === 'quietHoursEnd',
    enabledChanged: false,
  };
}

export function applyOutreachInputChange(
  outreachPrefs: OutreachPreferences | null,
  input: HTMLInputElement
): void {
  if (!outreachPrefs) return;
  const pref = input.dataset.outreach as keyof OutreachPreferences;
  (outreachPrefs as unknown as Record<string, unknown>)[pref] = input.checked;
}
