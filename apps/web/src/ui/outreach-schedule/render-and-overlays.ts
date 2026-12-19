import { formatDate, t } from '../../i18n/index.js';
import { escapeHtml as escape } from '../../utils/escape-html.js';
import { moveUpcomingItem } from '../upcoming-outreach-actions.js';
import {
  CHANNEL_ICONS,
  OUTREACH_ICONS,
  channelLabel,
  formatOutreachTime,
  priorityLabel,
} from './icons-and-format.js';
import type { OutreachOverlayHost, ScheduledOutreach } from './types.js';

export function renderOutreachModalMarkup(): string {
  return `
    <div class="outreach-schedule-backdrop"></div>
    <div class="outreach-schedule-modal" role="dialog" aria-modal="true" aria-labelledby="outreach-schedule-title">
      <header class="outreach-schedule-header">
        <div class="outreach-schedule-header-top">
          <div>
            <span class="outreach-schedule-eyebrow">${t('outreachSchedule.eyebrow')}</span>
            <h2 class="outreach-schedule-title" id="outreach-schedule-title">
              ${OUTREACH_ICONS.calendar}
              ${t('outreachSchedule.title')}
            </h2>
          </div>
          <button class="outreach-schedule-close" aria-label="${t('common.close')}">
            ${OUTREACH_ICONS.close}
          </button>
        </div>
        <div class="outreach-schedule-tabs">
          <button class="outreach-schedule-tab active" data-tab="upcoming">
            ${OUTREACH_ICONS.calendar}
            ${t('accessibility.upcoming')}
          </button>
          <button class="outreach-schedule-tab" data-tab="history">
            ${OUTREACH_ICONS.history}
            ${t('accessibility.history')}
          </button>
        </div>
      </header>
      <div class="outreach-schedule-content">
        <div class="outreach-schedule-loading">${t('common.loading')}</div>
      </div>
    </div>
  `;
}

export function renderUpcomingItem(item: ScheduledOutreach): string {
  const initial = escape(item.personaName.charAt(0));
  const channelIcon = CHANNEL_ICONS[item.channel] || CHANNEL_ICONS.sms;
  const timeStr = formatOutreachTime(item.scheduledFor);

  return `
    <div class="outreach-item" data-outreach-id="${escape(item.id)}" data-persona="${escape(item.personaId)}">
      <div class="outreach-item-header">
        <div class="outreach-item-persona">
          ${initial}
        </div>
        <div class="outreach-item-info">
          <p class="outreach-item-persona-name">${escape(item.personaName)}</p>
          <div class="outreach-item-meta">
            <span class="outreach-item-channel">${channelIcon} ${channelLabel(item.channel)}</span>
            <span class="outreach-item-time">${OUTREACH_ICONS.clock} ${timeStr}</span>
          </div>
        </div>
        <span class="outreach-item-priority ${item.priority}">${priorityLabel(item.priority)}</span>
      </div>
      <p class="outreach-item-preview">${escape(item.preview.body)}</p>
      <p class="outreach-item-reason">"${escape(item.reason)}"</p>
      <div class="outreach-item-actions" role="button" tabindex="0">
        <button class="outreach-item-btn outreach-item-btn--preview" data-action="preview" data-id="${escape(item.id)}">
          ${OUTREACH_ICONS.eye} ${t('accessibility.preview')}
        </button>
        ${item.canReschedule ? `
          <button class="outreach-item-btn outreach-item-btn--reschedule" data-action="reschedule" data-id="${escape(item.id)}">
            ${OUTREACH_ICONS.edit} ${t('outreachSchedule.reschedule')}
          </button>
        ` : ''}
        ${item.canCancel ? `
          <button class="outreach-item-btn outreach-item-btn--cancel" data-action="cancel" data-id="${escape(item.id)}">
            ${OUTREACH_ICONS.trash} ${t('common.cancel')}
          </button>
        ` : ''}
      </div>
    </div>
  `;
}

export function renderUpcomingList(
  container: Element,
  items: ScheduledOutreach[],
  onAction: (action: string, item: ScheduledOutreach) => Promise<void>
): void {
  if (items.length === 0) {
    container.innerHTML = `
      <div class="outreach-schedule-empty">
        <div class="outreach-schedule-empty-icon">${OUTREACH_ICONS.calendar}</div>
        <div class="outreach-schedule-empty-text">${t('outreachSchedule.emptyUpcoming')}</div>
        <div class="outreach-schedule-empty-subtext">${t('outreachSchedule.emptyUpcomingHint')}</div>
      </div>
    `;
    return;
  }

  container.innerHTML = items.map((item) => renderUpcomingItem(item)).join('');

  // Each button acts on the row it sits in (Preview used to look it up elsewhere and find nothing)
  container.querySelectorAll<HTMLElement>('[data-action]').forEach((btn) => {
    const item = items.find((i) => i.id === btn.dataset.id);
    btn.addEventListener('click', () => item && void onAction(btn.dataset.action ?? '', item));
  });
}

/** Opens the row's own item: the upcoming route already sent everything the preview shows. */
export function showOutreachPreview(item: ScheduledOutreach, host: OutreachOverlayHost): void {
  const preview = document.createElement('div');
  preview.className = 'outreach-preview-overlay';
  const personaId = escape(item.personaId);

  preview.innerHTML = `
    <div class="outreach-preview-backdrop"></div>
    <div class="outreach-preview-modal" data-persona="${personaId}">
      <header class="outreach-preview-header">
        <div class="outreach-preview-persona">${escape(item.personaName.charAt(0))}</div>
        <div>
          <h3 class="outreach-preview-title">${escape(item.personaName)}</h3>
          <span class="outreach-preview-channel">${channelLabel(item.channel || 'sms')} • ${escape(item.type.replace(/_/g, ' '))}</span>
        </div>
        <button class="outreach-preview-close" aria-label="${t('common.close')}">${OUTREACH_ICONS.close}</button>
      </header>
      <div class="outreach-preview-content">
        ${item.preview?.subject ? `<p class="outreach-preview-subject">${escape(item.preview.subject)}</p>` : ''}
        <div class="outreach-preview-message">${escape(item.preview?.body || item.reason)}</div>
      </div>
      <footer class="outreach-preview-footer">
        <span class="outreach-preview-time">${OUTREACH_ICONS.clock} ${t('outreachSchedule.scheduledFor', { time: formatOutreachTime(new Date(item.scheduledFor)) })}</span>
      </footer>
    </div>
  `;

  host.ensurePreviewStyles();
  document.body.appendChild(preview);

  requestAnimationFrame(() => {
    preview.classList.add('open');
  });

  preview.querySelector('.outreach-preview-backdrop')?.addEventListener('click', () => {
    preview.classList.remove('open');
    host.trackedTimeout(() => preview.remove(), 200);
  });
  preview.querySelector('.outreach-preview-close')?.addEventListener('click', () => {
    preview.classList.remove('open');
    host.trackedTimeout(() => preview.remove(), 200);
  });
}

export function showOutreachReschedule(item: ScheduledOutreach, host: OutreachOverlayHost): void {
  const reschedule = document.createElement('div');
  reschedule.className = 'outreach-reschedule-overlay';

  const now = new Date();
  const in1Hour = new Date(now.getTime() + 3600000);
  const in3Hours = new Date(now.getTime() + 3 * 3600000);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const clock = (d: Date) => formatDate(d, { hour: 'numeric', minute: '2-digit' });
  reschedule.innerHTML = `
    <div class="outreach-preview-backdrop"></div>
    <div class="outreach-reschedule-modal">
      <h3 class="outreach-reschedule-title">${t('outreachSchedule.rescheduleTitle')}</h3>
      <div class="outreach-reschedule-options">
        <button class="outreach-reschedule-option" data-time="${in1Hour.toISOString()}">
          ${t('outreachSchedule.inOneHour', { time: clock(in1Hour) })}
        </button>
        <button class="outreach-reschedule-option" data-time="${in3Hours.toISOString()}">
          ${t('outreachSchedule.inThreeHours', { time: clock(in3Hours) })}
        </button>
        <button class="outreach-reschedule-option" data-time="${tomorrow.toISOString()}">
          ${t('outreachSchedule.tomorrowMorning', { time: clock(tomorrow) })}
        </button>
      </div>
      <button class="outreach-reschedule-cancel">${t('common.cancel')}</button>
    </div>
  `;

  host.ensurePreviewStyles();
  document.body.appendChild(reschedule);

  requestAnimationFrame(() => {
    reschedule.classList.add('open');
  });

  const close = () => {
    reschedule.classList.remove('open');
    host.trackedTimeout(() => reschedule.remove(), 200);
  };

  reschedule.querySelector('.outreach-preview-backdrop')?.addEventListener('click', close);
  reschedule.querySelector('.outreach-reschedule-cancel')?.addEventListener('click', close);

  reschedule.querySelectorAll<HTMLElement>('.outreach-reschedule-option').forEach((btn) => {
    btn.addEventListener('click', async () => {
      // Moved or not, the list is read again so it shows what is really set
      await moveUpcomingItem(item, btn.dataset.time ?? '');
      close();
      await host.onReload();
    });
  });
}
