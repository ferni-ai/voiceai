import { formatDate as formatLocaleDate, t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import {
  daysUntilLabel,
  escapeHtml,
  formatDate,
  formatDateStr,
  getDayNumber,
  getMonthAbbrev,
  getTimelineIcon,
  groupTimelineByMonth,
  monthAbbrev,
} from './helpers.js';
import { ICONS } from './icons.js';
import { renderEventsTab, renderGiftsTab, renderNotesTab } from './render-tabs-details.js';
import type { RelationshipCardState, TimelineItem } from './types.js';

export function renderTabContent(state: RelationshipCardState): string {
  switch (state.activeTab) {
    case 'overview':
      return renderOverviewTab(state);
    case 'timeline':
      return renderTimelineTab(state);
    case 'gifts':
      return renderGiftsTab(state);
    case 'events':
      return renderEventsTab(state);
    case 'notes':
      return renderNotesTab(state);
    default:
      return renderOverviewTab(state);
  }
}

function renderOverviewTab(state: RelationshipCardState): string {
  const person = state.person!;
  const upcomingDates = (person.importantDates || [])
    .filter((d) => d.daysUntil !== undefined && d.daysUntil >= 0 && d.daysUntil <= 60)
    .sort((a, b) => (a.daysUntil || 0) - (b.daysUntil || 0));
  const recentTimeline = state.timeline.slice(0, 5);
  const upcomingMeetings = state.sharedCalendar?.upcoming || [];

  return `
    ${
      upcomingMeetings.length > 0
        ? `
      <div class="rc-section">
        <div class="rc-section-title">${ICONS.calendar} ${t('relationshipCard.scheduledTogether')}</div>
        ${upcomingMeetings
          .slice(0, 3)
          .map((meeting) => {
            const meetingDate = new Date(meeting.date);
            const daysUntil = Math.ceil((meetingDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
            return `
            <div class="rc-event-item">
              <div class="rc-event-date">
                <span class="rc-event-date-month">${monthAbbrev(meetingDate)}</span>
                <span class="rc-event-date-day">${meetingDate.getDate()}</span>
              </div>
              <div class="rc-event-info">
                <div class="rc-event-title">${escapeHtml(meeting.title)}</div>
                <div class="rc-event-meta">
                  ${daysUntil === 0 ? t('common.today') : daysUntil === 1 ? t('relationshipCard.tomorrow') : tp('relationshipCard.inDays', daysUntil)}
                  · ${formatLocaleDate(meetingDate, { hour: 'numeric', minute: '2-digit' })}
                  ${meeting.location ? ` · ${escapeHtml(meeting.location)}` : ''}
                </div>
              </div>
            </div>
          `;
          })
          .join('')}
        ${
          upcomingMeetings.length > 3
            ? `
          <button class="rc-add-btn" data-action="view-all-events" style="margin-top: var(--space-2, 0.5rem);">
            ${tp('relationshipCard.viewAllMeetings', upcomingMeetings.length)}
          </button>
        `
            : ''
        }
      </div>
    `
        : ''
    }

    ${
      upcomingDates.length > 0
        ? `
      <div class="rc-section">
        <div class="rc-section-title">${ICONS.heart} ${t('relationshipCard.comingUp')}</div>
        ${upcomingDates
          .map(
            (date) => `
          <div class="rc-event-item">
            <div class="rc-event-date">
              <span class="rc-event-date-month">${getMonthAbbrev(date.date)}</span>
              <span class="rc-event-date-day">${getDayNumber(date.date)}</span>
            </div>
            <div class="rc-event-info">
              <div class="rc-event-title">${date.label || date.type}</div>
              <div class="rc-event-meta">${daysUntilLabel(date.daysUntil, true)}</div>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `
        : ''
    }

    <div class="rc-section">
      <div class="rc-section-title">${ICONS.clock} ${t('relationshipCard.recentActivity')}</div>
      ${
        recentTimeline.length > 0
          ? recentTimeline.map((item) => renderTimelineItem(item)).join('')
          : `<div class="rc-empty">
          <p class="rc-empty-text">${t('relationshipCard.noActivityRecorded')}</p>
        </div>`
      }
      ${
        state.timeline.length > 5
          ? `
        <button class="rc-add-btn" data-action="view-all-timeline">
          ${tp('relationshipCard.viewAllMoments', state.timeline.length)}
        </button>
      `
          : ''
      }
    </div>

    ${
      person.interests && person.interests.length > 0
        ? `
      <div class="rc-section">
        <div class="rc-section-title">${ICONS.star} ${t('relationshipCard.theirInterests')}</div>
        <div class="rc-interests">
          ${person.interests
            .map(
              (interest) => `
            <span class="rc-interest-tag">${escapeHtml(interest)}</span>
          `
            )
            .join('')}
        </div>
      </div>
    `
        : ''
    }
  `;
}

function renderTimelineTab(state: RelationshipCardState): string {
  if (state.isLoadingSection) {
    return `<div class="rc-loading">${t('relationshipCard.loadingYourStory')}</div>`;
  }

  if (state.timeline.length === 0) {
    return `
      <div class="rc-empty">
        <div class="rc-empty-icon">${ICONS.clock}</div>
        <div class="rc-empty-title">${t('relationshipCard.noMomentsRecorded')}</div>
        <p class="rc-empty-text">${t('relationshipCard.everyCallBecomesPart')}</p>
      </div>
      <button class="rc-add-btn" data-action="add-interaction">
        ${ICONS.plus} ${t('relationshipCard.logAMoment')}
      </button>
    `;
  }

  const grouped = groupTimelineByMonth(state.timeline);

  return (
    Object.entries(grouped)
      .map(
        ([month, items]) => `
    <div class="rc-section">
      <div class="rc-section-title">${month}</div>
      ${items.map((item) => renderTimelineItem(item)).join('')}
    </div>
  `
      )
      .join('') +
    `
    <button class="rc-add-btn" data-action="add-interaction">
      ${ICONS.plus} ${t('relationshipCard.logAMoment')}
    </button>
  `
  );
}

function renderTimelineItem(item: TimelineItem): string {
  const date = new Date(item.date);
  const icon = getTimelineIcon(item.type);

  return `
    <div class="rc-timeline-item">
      <div class="rc-timeline-icon ${item.direction}">
        ${icon}
      </div>
      <div class="rc-timeline-content">
        <div class="rc-timeline-title">${escapeHtml(item.title)}</div>
        <div class="rc-timeline-meta">
          ${formatDate(date)}
          ${item.duration ? ` · ${t('relationshipCard.durationMin', { count: item.duration })}` : ''}
          ${item.platform ? ` · ${item.platform}` : ''}
          ${item.sentiment ? `<span class="rc-sentiment-dot ${item.sentiment}"></span>` : ''}
        </div>
        ${item.summary ? `<div class="rc-timeline-summary">${escapeHtml(item.summary)}</div>` : ''}
        ${
          item.topics && item.topics.length > 0
            ? `
          <div class="rc-timeline-topics">
            ${item.topics.map((topic) => `<span class="rc-topic-tag">${escapeHtml(topic)}</span>`).join('')}
          </div>
        `
            : ''
        }
      </div>
    </div>
  `;
}
