import { formatDate, t } from '../i18n/index.js';
import { apiGet, apiPost } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';
import { startOAuthConnect } from '../services/oauth-connect.service.js';
import { toast } from './whisper.ui.js';
import {
  bindCalendarNotice,
  calendarDataState,
  calendarNoticeHtml,
  loadCalendar,
} from './calendar-view-load.js';
import { ICONS } from './calendar-view/icons.js';
import { renderInsightsView } from './calendar-view/render-insights.js';
import {
  generateMayaPatternNotice,
  getEventEmotionalContext,
  renderPracticeView,
} from './calendar-view/render-practice.js';
import {
  renderMonthView,
  renderSyncStatus,
  renderTodayView,
  renderWeekView,
} from './calendar-view/render-schedule.js';
import { getCalendarViewStyles } from './calendar-view/styles.js';

import type {
  CalendarAnalyticsData,
  CalendarEvent,
  CalendarLoadFactors,
  CalendarPattern,
  CalendarViewCallbacks,
  DailyLoadTrend,
  DayOverview,
  PracticeViewAPIResponse,
  RecoveryInsight,
  ViewMode,
  WeekOverview,
} from './calendar-view/types.js';

export type {
  CalendarAnalyticsData,
  CalendarEvent,
  CalendarLoadFactors,
  CalendarPattern,
  CalendarViewCallbacks,
  DailyLoadTrend,
  DayOverview,
  RecoveryInsight,
  WeekOverview,
};

const log = createLogger('CalendarViewUI');

class CalendarViewUI {
  private panel: HTMLElement | null = null;
  private wrapper: HTMLElement | null = null;
  private callbacks: CalendarViewCallbacks = {};
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;
  private isConnected = false;
  private showExternalEvents = true;
  private viewMode: ViewMode = 'practice';
  private todayData: DayOverview | null = null;
  private weekData: WeekOverview | null = null;
  private currentDate: Date = new Date();
  private analyticsData: CalendarAnalyticsData | null = null;
  private isLoadingAnalytics = false;
  private practiceViewData: PracticeViewAPIResponse | null = null;
  private isLoadingPracticeView = false;
  private practiceViewTried = false;

  initialize(): void {
    if (this.panel) return;

    document.querySelectorAll('.calendar-view').forEach((el) => el.remove());

    this.injectStyles();
    this.createPanel();
  }

  setCallbacks(callbacks: CalendarViewCallbacks): void {
    this.callbacks = callbacks;
  }

  async show(): Promise<void> {
    this.initialize();
    if (!this.panel || !this.wrapper) return;

    this.renderLoading();
    this.panel.classList.add('calendar-view--visible');
    this.isVisible = true;

    await this.loadCalendarData();
  }

  hide(): void {
    if (!this.panel) return;

    this.panel.classList.remove('calendar-view--visible');
    this.isVisible = false;
    this.callbacks.onClose?.();
  }

  toggle(): void {
    if (this.isVisible) {
      this.hide();
    } else {
      void this.show();
    }
  }

  async refresh(): Promise<void> {
    if (!this.isVisible) return;
    await this.loadCalendarData();
  }

  private createPanel(): void {
    this.panel = document.createElement('div');
    this.panel.className = 'calendar-view';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'true');
    this.panel.setAttribute('aria-labelledby', 'calendar-view-title');

    this.panel.innerHTML = `
      <div class="calendar-view__backdrop"></div>
      <div class="calendar-view__wrapper">
        <div class="calendar-view__content"></div>
      </div>
    `;

    this.wrapper = this.panel.querySelector('.calendar-view__content');

    const backdrop = this.panel.querySelector('.calendar-view__backdrop');
    backdrop?.addEventListener('click', () => this.hide());

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isVisible) {
        this.hide();
      }
    });

    document.body.appendChild(this.panel);
  }

  private async loadCalendarData(): Promise<void> {
    this.practiceViewTried = false;
    this.renderLoading();

    const load = await loadCalendar<DayOverview, WeekOverview>();
    this.panel?.setAttribute('data-state', calendarDataState(load));
    this.panel?.removeAttribute('aria-busy');
    if (load.kind !== 'ready') {
      this.renderNotice(load.kind);
      return;
    }
    this.isConnected = load.connected;
    this.todayData = load.today;
    this.weekData = load.week;
    this.renderContent();
  }

  private renderNotice(kind: 'signed-out' | 'offline' | 'error'): void {
    const body = this.wrapper?.querySelector('.calendar-view__loading');
    if (!this.wrapper || !body) return;
    body.outerHTML = calendarNoticeHtml(kind);
    bindCalendarNotice(this.wrapper, () => void this.loadCalendarData());
  }

  private renderLoading(): void {
    if (!this.wrapper) return;
    this.panel?.setAttribute('data-state', 'loading');
    this.panel?.setAttribute('aria-busy', 'true');

    this.wrapper.innerHTML = `
      <header class="calendar-view__header">
        <div class="calendar-view__icon">${ICONS.calendar}</div>
        <h2 class="calendar-view__title" id="calendar-view-title">${t('calendarView.yourSchedule')}</h2>
        <button class="calendar-view__close" aria-label="${t('common.close')}">
          ${ICONS.close}
        </button>
      </header>
      <div class="calendar-view__loading">
        <div class="calendar-view__spinner"></div>
        <p>${t('calendarView.loadingYourSchedule')}</p>
      </div>
    `;

    this.bindCloseButton();
  }

  private renderContent(): void {
    if (!this.wrapper) return;

    const today = new Date();
    const dateStr = formatDate(today, { weekday: 'long', month: 'long', day: 'numeric' });

    this.wrapper.innerHTML = `
      <header class="calendar-view__header">
        <div class="calendar-view__icon">${this.viewMode === 'practice' ? ICONS.heart : ICONS.calendar}</div>
        <div class="calendar-view__header-content">
          <h2 class="calendar-view__title" id="calendar-view-title">${t(this.viewMode === 'practice' ? 'calendarView.whatsAhead' : 'calendarView.yourSchedule')}</h2>
          <p class="calendar-view__date">${dateStr}</p>
        </div>
        <button class="calendar-view__close" aria-label="${t('common.close')}">
          ${ICONS.close}
        </button>
      </header>

      <div class="calendar-view__tabs">
        <button aria-label="${t('calendarView.practiceViewWithInsights')}" class="calendar-view__tab ${this.viewMode === 'practice' ? 'calendar-view__tab--active' : ''}" data-view="practice">
          ${ICONS.heart}
          ${t('calendarView.practice')}
        </button>
        <button class="calendar-view__tab ${this.viewMode === 'today' ? 'calendar-view__tab--active' : ''}" data-view="today">
          ${ICONS.sun}
          ${t('common.today')}
        </button>
        <button class="calendar-view__tab ${this.viewMode === 'week' ? 'calendar-view__tab--active' : ''}" data-view="week">
          ${ICONS.clock}
          ${t('accessibility.week')}
        </button>
        <button class="calendar-view__tab ${this.viewMode === 'month' ? 'calendar-view__tab--active' : ''}" data-view="month">
          ${ICONS.calendar}
          ${t('accessibility.month')}
        </button>
        <button class="calendar-view__tab ${this.viewMode === 'insights' ? 'calendar-view__tab--active' : ''}" data-view="insights">
          ${ICONS.chart}
          ${t('accessibility.insights')}
        </button>
      </div>

      <div class="calendar-view__body">
        ${this.renderViewContent()}
      </div>

      ${renderSyncStatus(this.isConnected, this.showExternalEvents)}

      <footer class="calendar-view__footer">
        <p class="calendar-view__footer-hint">${t('calendarView.footerHint')}</p>
      </footer>
    `;

    this.bindCloseButton();
    this.bindTabs();
    this.bindActions();
    this.bindSyncToggle();
  }

  private renderViewContent(): string {
    switch (this.viewMode) {
      case 'practice':
        return this.renderPracticeView();
      case 'today':
        return renderTodayView(this.todayData);
      case 'week':
        return renderWeekView(this.weekData);
      case 'month':
        return renderMonthView(this.currentDate, this.todayData, this.weekData);
      case 'insights':
        return renderInsightsView(this.isLoadingAnalytics, this.analyticsData);
      default:
        return this.renderPracticeView();
    }
  }

  private renderPracticeView(): string {
    if (!this.practiceViewData && !this.isLoadingPracticeView && !this.practiceViewTried) {
      void this.loadPracticeViewData();
    }
    return renderPracticeView({
      isLoading: this.isLoadingPracticeView,
      apiData: this.practiceViewData,
      todayData: this.todayData,
      weekData: this.weekData,
    });
  }

  private generateMayaPatternNotice(): string | null {
    return generateMayaPatternNotice(this.weekData);
  }

  private getEventEmotionalContext(
    event: CalendarEvent
  ): { persona: string; insight: string } | null {
    return getEventEmotionalContext(event);
  }

  private bindSyncToggle(): void {
    const toggle = this.wrapper?.querySelector(
      '[data-action="toggle-external"]'
    ) as HTMLInputElement;
    if (toggle) {
      toggle.addEventListener('change', () => {
        this.showExternalEvents = toggle.checked;
        void this.loadCalendarData();
      });
    }
  }

  private bindCloseButton(): void {
    const closeBtn = this.wrapper?.querySelector('.calendar-view__close');
    closeBtn?.addEventListener('click', () => this.hide());
  }

  private bindTabs(): void {
    const tabs = this.wrapper?.querySelectorAll('.calendar-view__tab');
    tabs?.forEach((tab) => {
      tab.addEventListener('click', () => {
        const view = (tab as HTMLElement).dataset.view as ViewMode;
        if (view && view !== this.viewMode) {
          this.viewMode = view;
          if (view === 'insights' && !this.analyticsData) {
            void this.loadAnalyticsData();
          } else {
            this.renderContent();
          }
        }
      });
    });
  }

  private async loadPracticeViewData(): Promise<void> {
    if (this.isLoadingPracticeView) return;
    this.practiceViewTried = true;
    this.isLoadingPracticeView = true;
    this.renderContent();

    try {
      const response = await apiGet<PracticeViewAPIResponse>('/api/practice-view');
      if (response?.ok && response.data) {
        this.practiceViewData = response.data;
        log.debug('Loaded practice view data', {
          eventsCount: response.data.todayEvents.length,
          intentionsCount: response.data.intentions.length,
        });
      } else {
        log.warn('Practice view API returned empty or error, using fallback');
        this.practiceViewData = null;
      }
    } catch (error) {
      log.error('Failed to load practice view data', error);
      this.practiceViewData = null;
    } finally {
      this.isLoadingPracticeView = false;
      this.renderContent();
    }
  }

  private async markIntentionComplete(intentionId: string, box: HTMLInputElement): Promise<void> {
    const completed = box.checked;
    box.disabled = true;
    const response = await apiPost(
      `/api/practice-view/intentions/${encodeURIComponent(intentionId)}/complete`,
      { completed }
    );
    box.disabled = false;
    if (!response.ok) {
      box.checked = !completed;
      toast.error(t('calendarView.intentionNotSaved'));
      return;
    }
    const intention = this.practiceViewData?.intentions.find((i) => i.id === intentionId);
    if (intention) intention.completed = completed;
  }

  private async loadAnalyticsData(): Promise<void> {
    this.isLoadingAnalytics = true;
    this.renderContent();

    try {
      const response = await apiGet<CalendarAnalyticsData>('/api/calendar/analytics');
      if (response?.ok && response.data) {
        this.analyticsData = response.data;
      } else {
        this.analyticsData = null;
        log.debug('No calendar analytics data available');
      }
    } catch (error) {
      log.warn({ error: String(error) }, 'Failed to load calendar analytics');
      this.analyticsData = null;
    } finally {
      this.isLoadingAnalytics = false;
      this.renderContent();
    }
  }

  private bindActions(): void {
    const wrapper = this.wrapper;
    if (!wrapper) return;

    wrapper.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = (btn as HTMLElement).dataset.action;
        switch (action) {
          case 'connect':
          case 'connect-google':
            void this.startConnect('google_calendar');
            break;
          case 'connect-apple':
          case 'open-settings':
            this.openCalendarSettings();
            break;
          case 'connect-outlook':
            void this.startConnect('microsoft_calendar');
            break;
          case 'add':
            this.callbacks.onAddEvent?.();
            break;
          case 'retry':
            void this.loadCalendarData();
            break;
          case 'prev-month':
            this.shiftMonth(-1);
            break;
          case 'next-month':
            this.shiftMonth(1);
            break;
          case 'go-today':
            this.currentDate = new Date();
            this.viewMode = 'today';
            this.renderContent();
            break;
        }
      });
    });

    wrapper.querySelectorAll<HTMLInputElement>('input[data-intention-id]').forEach((box) => {
      box.addEventListener('change', () =>
        void this.markIntentionComplete(box.dataset.intentionId ?? '', box)
      );
    });

    wrapper.querySelectorAll('.calendar-view__event').forEach((el) => {
      el.addEventListener('click', () => {
        const eventId = (el as HTMLElement).dataset.eventId;
        if (eventId) this.callbacks.onEventClick?.(eventId);
      });
    });
  }

  private shiftMonth(delta: number): void {
    this.currentDate = new Date(
      this.currentDate.getFullYear(),
      this.currentDate.getMonth() + delta,
      1
    );
    this.renderContent();
  }

  private async startConnect(provider: 'google_calendar' | 'microsoft_calendar'): Promise<void> {
    const result = await startOAuthConnect(provider);
    if (!result.success) toast.error(result.error ?? t('toasts.couldNotConnect'));
  }

  private openCalendarSettings(): void {
    this.hide();
    import('./calendar-settings.ui.js')
      .then((mod) => mod.showCalendarSettings())
      .catch((err) => log.error('Failed to open calendar settings', err));
  }

  private injectStyles(): void {
    if (this.styleElement) return;

    this.styleElement = document.createElement('style');
    this.styleElement.textContent = getCalendarViewStyles();
    document.head.appendChild(this.styleElement);
  }
}

export const calendarViewUI = new CalendarViewUI();

export function showCalendarView(): void {
  void calendarViewUI.show();
}

export function hideCalendarView(): void {
  calendarViewUI.hide();
}

export function toggleCalendarView(): void {
  calendarViewUI.toggle();
}

export function setCalendarViewCallbacks(callbacks: CalendarViewCallbacks): void {
  calendarViewUI.setCallbacks(callbacks);
}
