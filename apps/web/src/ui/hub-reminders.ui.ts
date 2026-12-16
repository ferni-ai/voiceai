/** Voice Reminders section for Your Day (Ferni Hub). */

import { t } from '../i18n/index.js';
import { apiDelete, apiPost } from '../utils/api.js';
import type { VoiceReminder } from './ferni-hub-data.js';
import { getTrackedIcon, SECTION_ICONS } from './icons/hub-icons.js';
import { escapeHtml } from './trust-dashboard-data.js';
import { toast } from './whisper.ui.js';

export function renderRemindersSection(
  reminders: VoiceReminder[],
  formatDate: (value: string | number) => string
): string {
  const cards = reminders
    .map((reminder) => {
      const whenText = reminder.scheduledFor ? formatDate(reminder.scheduledFor) : '';
      return `
        <div class="ferni-hub-card ferni-hub-reminder-card" data-reminder-id="${escapeHtml(reminder.id)}">
          <div class="ferni-hub-card-icon ferni-hub-reminder-icon">
            ${getTrackedIcon('reminder')}
          </div>
          <div class="ferni-hub-card-content">
            <p class="ferni-hub-card-description">${escapeHtml(reminder.message)}</p>
            ${whenText ? `<div class="ferni-hub-card-meta"><span class="ferni-hub-card-due">${escapeHtml(whenText)}</span></div>` : ''}
            <div class="ferni-hub-tracked-actions">
              <button type="button" class="ferni-hub-tracked-action" data-reminder-action="complete" data-reminder-id="${escapeHtml(reminder.id)}">${escapeHtml(t('ui.reminderDone'))}</button>
              <button type="button" class="ferni-hub-tracked-action" data-reminder-action="remove" data-reminder-id="${escapeHtml(reminder.id)}">${escapeHtml(t('ui.reminderRemove'))}</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <section class="ferni-hub-section ferni-hub-reminders">
      <h2 class="ferni-hub-section-title">
        <span class="ferni-hub-section-icon">${SECTION_ICONS.clipboardList}</span>
        ${escapeHtml(t('ui.remindersTitle'))}
      </h2>
      <p class="ferni-hub-section-subtitle">${escapeHtml(t('ui.remindersSubtitle'))}</p>
      <div class="ferni-hub-cards ferni-hub-cards-compact">
        ${cards}
      </div>
    </section>
  `;
}

export function bindReminderActions(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>('[data-reminder-action]').forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      const id = btn.dataset.reminderId;
      const action = btn.dataset.reminderAction;
      if (!id || !action) return;
      const card = btn.closest<HTMLElement>('.ferni-hub-reminder-card');
      const cardBtns = card?.querySelectorAll<HTMLButtonElement>('button') ?? [];
      cardBtns.forEach((b) => {
        b.disabled = true;
      });
      const encoded = encodeURIComponent(id);
      const req =
        action === 'complete'
          ? apiPost(`/api/reminders/${encoded}/complete`).then((res) =>
              res.status === 404 ? apiDelete(`/api/reminders/${encoded}`) : res
            )
          : apiDelete(`/api/reminders/${encoded}`);
      void req.then((res) => {
        if (res.ok) {
          const section = card?.closest('.ferni-hub-reminders');
          card?.remove();
          if (section && section.querySelectorAll('.ferni-hub-reminder-card').length === 0) {
            section.remove();
          }
        } else {
          toast.error(t('ui.reminderUpdateFailed'));
          cardBtns.forEach((b) => {
            b.disabled = false;
          });
        }
      });
    });
  });
}
