import { formatNumber, t } from '../../i18n/index.js';
import { ICONS } from './icons.js';
import type { CalendarAnalyticsData } from './types.js';

function renderHealthScoreCard(healthScore: number, recommendations: string[]): string {
  const circumference = 2 * Math.PI * 32;
  const offset = circumference - (healthScore / 100) * circumference;
  let scoreClass = '';
  let insight = recommendations[0] || t('calendarView.insightBalanced');

  if (healthScore < 40) {
    scoreClass = 'critical';
    insight = recommendations[0] || t('calendarView.insightNeedsAttention');
  } else if (healthScore < 70) {
    scoreClass = 'warning';
    insight = recommendations[0] || t('calendarView.insightAdjustments');
  }

  return `
    <div class="calendar-view__health-score">
      <div class="calendar-view__health-score-circle">
        <svg viewBox="0 0 80 80" width="80" height="80">
          <circle class="calendar-view__health-score-bg" cx="40" cy="40" r="32"/>
          <circle
            class="calendar-view__health-score-fill ${scoreClass}"
            cx="40" cy="40" r="32"
            stroke-dasharray="${circumference}"
            stroke-dashoffset="${offset}"
          />
        </svg>
        <span class="calendar-view__health-score-value">${healthScore}</span>
      </div>
      <div class="calendar-view__health-score-details">
        <div class="calendar-view__health-score-label">${t('calendarView.calendarHealth')}</div>
        <div class="calendar-view__health-score-insight">${insight}</div>
      </div>
    </div>
  `;
}

function renderMetricsGrid(analyticsData: CalendarAnalyticsData): string {
  const { loadFactors, weekOverWeekChange } = analyticsData;
  const focusPercent = Math.round((loadFactors?.weeklyFocusTimeRatio || 0) * 100);
  const backToBackPercent = Math.round(loadFactors?.weeklyBackToBackPercentage || 0);
  const meetingTrend = weekOverWeekChange?.meetingHoursChange || 0;

  return `
    <div class="calendar-view__metrics-grid">
      <div class="calendar-view__metric-card">
        <div class="calendar-view__metric-icon">${ICONS.clock}</div>
        <div class="calendar-view__metric-value">${t('calendarView.hoursShort', { hours: Math.round(loadFactors?.weeklyMeetingHours || 0) })}</div>
        <div class="calendar-view__metric-label">${t('calendarView.meetingHours')}</div>
        ${meetingTrend !== 0 ? `<div class="calendar-view__metric-trend ${meetingTrend < 0 ? 'positive' : 'negative'}">${t('calendarView.percentChange', { change: formatNumber(meetingTrend, { signDisplay: 'exceptZero' }) })}</div>` : ''}
      </div>

      <div class="calendar-view__metric-card">
        <div class="calendar-view__metric-icon">${ICONS.target}</div>
        <div class="calendar-view__metric-value">${focusPercent}%</div>
        <div class="calendar-view__metric-label">${t('calendarView.focusTime')}</div>
      </div>

      <div class="calendar-view__metric-card">
        <div class="calendar-view__metric-icon">${ICONS.zap}</div>
        <div class="calendar-view__metric-value">${backToBackPercent}%</div>
        <div class="calendar-view__metric-label">${t('calendarView.backToBack')}</div>
      </div>

      <div class="calendar-view__metric-card">
        <div class="calendar-view__metric-icon">${ICONS.calendar}</div>
        <div class="calendar-view__metric-value">${loadFactors?.lightestDayThisWeek || '-'}</div>
        <div class="calendar-view__metric-label">${t('calendarView.lightestDay')}</div>
      </div>
    </div>
  `;
}

export function renderInsightsView(
  isLoadingAnalytics: boolean,
  analyticsData: CalendarAnalyticsData | null
): string {
  if (isLoadingAnalytics) {
    return `
      <div class="calendar-view__insights-loading">
        <div class="calendar-view__spinner"></div>
        <p>${t('calendarView.analyzingYourCalendar')}</p>
      </div>
    `;
  }

  if (!analyticsData) {
    return `
      <div class="calendar-view__empty">
        <div class="calendar-view__empty-icon">${ICONS.chart}</div>
        <p>${t('calendarView.connectCalendarToSeeInsights')}</p>
      </div>
    `;
  }

  const { healthScore, dailyTrends, patterns, recoveryInsight, recommendations } = analyticsData;
  const maxHours = Math.max(...(dailyTrends || []).map((d) => d.meetingHours), 8);
  const chartBars = (dailyTrends || [])
    .map((day) => {
      const heightPercent = (day.meetingHours / maxHours) * 100;
      return `
      <div class="calendar-view__chart-bar-container">
        <div class="calendar-view__chart-bar-track">
          <div
            class="calendar-view__chart-bar ${day.isOverloaded ? 'overloaded' : ''}"
            style="height: ${heightPercent}%"
            title="${t('calendarView.meetingHoursTitle', { hours: day.meetingHours })}"
          ></div>
        </div>
        <span class="calendar-view__chart-bar-label">${day.dayName.slice(0, 3)}</span>
      </div>
    `;
    })
    .join('');

  const patternCards = (patterns || [])
    .map(
      (pattern) => `
    <div class="calendar-view__pattern-card ${pattern.severity}">
      <div class="calendar-view__pattern-content">
        <div class="calendar-view__pattern-title">${pattern.title}</div>
        <div class="calendar-view__pattern-description">${pattern.description}</div>
      </div>
    </div>
  `
    )
    .join('');

  return `
    <div class="calendar-view__insights">
      ${renderHealthScoreCard(healthScore, recommendations)}
      ${renderMetricsGrid(analyticsData)}
      ${
        dailyTrends && dailyTrends.length > 0
          ? `<div class="calendar-view__weekly-chart">
              <div class="calendar-view__weekly-chart-title">${t('calendarView.weeklyMeetingLoad')}</div>
              <div class="calendar-view__chart-bars">${chartBars}</div>
            </div>`
          : ''
      }
      ${patterns && patterns.length > 0 ? `<div class="calendar-view__patterns-section">${patternCards}</div>` : ''}
      ${
        recoveryInsight && recoveryInsight.urgency !== 'low'
          ? `<div class="calendar-view__recovery-action" role="button" tabindex="0">
              <div class="calendar-view__recovery-info">
                <div class="calendar-view__recovery-icon">${ICONS.heart}</div>
                <div class="calendar-view__recovery-text">
                  <h4>${t('calendarView.recoveryRecommended')}</h4>
                  <p>${recoveryInsight.message}</p>
                </div>
              </div>
            </div>`
          : ''
      }
    </div>
  `;
}
