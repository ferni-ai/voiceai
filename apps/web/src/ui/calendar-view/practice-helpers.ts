import { formatDate, t } from '../../i18n/index.js';
import { formatEventTime } from './helpers.js';
import { ICONS } from './icons.js';
import type { CalendarEvent, WeekOverview } from './types.js';

export interface PracticeWeekDayItem {
  date: string;
  shortName: string;
  dayNum: number;
  isToday: boolean;
  hasEvent: boolean;
  hasTask: boolean;
  hasReminder: boolean;
  hasHabit: boolean;
  insight: string;
}

export function getWeekWithInsights(
  today: Date,
  weekData: WeekOverview | null
): PracticeWeekDayItem[] {
  const days: PracticeWeekDayItem[] = [];
  const dayInsightKeys = [
    'calendarView.dayRestDay',
    'calendarView.dayFreshStart',
    'calendarView.dayBuildMomentum',
    'calendarView.dayMidWeekCheck',
    'calendarView.dayAlmostThere',
    'calendarView.dayWindDown',
    'calendarView.dayReflect',
  ];

  const startOfWeek = new Date(today);
  startOfWeek.setDate(today.getDate() - today.getDay());

  for (let i = 0; i < 7; i++) {
    const date = new Date(startOfWeek);
    date.setDate(startOfWeek.getDate() + i);
    const dateStr = date.toISOString().split('T')[0] ?? '';

    const dayData = weekData?.days?.find((d) => d.date === dateStr);
    const hasEvents = (dayData?.events?.length || 0) > 0;
    const dayOfWeek = date.getDay();

    days.push({
      date: dateStr,
      shortName: formatDate(date, { weekday: 'short' }),
      dayNum: date.getDate(),
      isToday: date.toDateString() === today.toDateString(),
      hasEvent: hasEvents,
      hasTask: dayData?.tasks?.length ? dayData.tasks.length > 0 : false,
      hasReminder: dayData?.reminders?.length ? dayData.reminders.length > 0 : false,
      hasHabit: dayData?.habits?.length ? dayData.habits.length > 0 : false,
      insight: getDayInsight(date, today, dayInsightKeys[dayOfWeek] ?? ''),
    });
  }

  return days;
}

function getDayInsight(date: Date, today: Date, defaultInsightKey: string): string {
  const isTodayDate = date.toDateString() === today.toDateString();
  const dayOfWeek = date.getDay();

  if (isTodayDate) {
    const hour = today.getHours();
    if (hour < 12) return t('calendarView.morningIntention');
    if (hour < 17) return t('calendarView.stayPresent');
    return t('calendarView.reflectAndCelebrate');
  }

  if (date.getMonth() === 0 && date.getDate() === 1) {
    return t('calendarView.newBeginning');
  }

  if (dayOfWeek === 0 || dayOfWeek === 6) {
    return t('calendarView.recharge');
  }

  return defaultInsightKey ? t(defaultInsightKey) : '';
}

export function renderPracticeEvent(event: CalendarEvent): string {
  const time = formatEventTime(event.startTime, event.endTime);
  const emotionalContext = getEventEmotionalContext(event);

  return `
    <div class="calendar-view__practice-event" data-event-id="${event.id}">
      <div class="calendar-view__practice-event-time">${time}</div>
      <div class="calendar-view__practice-event-content">
        <div class="calendar-view__practice-event-title">${event.title}</div>
        ${
          event.location
            ? `<div class="calendar-view__practice-event-location">${ICONS.mapPin}${event.location}</div>`
            : ''
        }
        ${
          emotionalContext
            ? `<div class="calendar-view__practice-event-insight">
                <span class="calendar-view__practice-insight-persona">${emotionalContext.persona}</span>
                ${emotionalContext.insight}
              </div>`
            : ''
        }
      </div>
    </div>
  `;
}

export function getEventEmotionalContext(
  event: CalendarEvent
): { persona: string; insight: string } | null {
  const title = event.title.toLowerCase();

  if (title.includes('meeting') || title.includes('sync') || title.includes('1:1')) {
    return {
      persona: t('calendarView.jordanSuggests'),
      insight: t('calendarView.setClearIntention'),
    };
  }

  if (
    title.includes('doctor') ||
    title.includes('therapy') ||
    title.includes('gym') ||
    title.includes('yoga')
  ) {
    return {
      persona: t('calendarView.mayaNoticesLabel'),
      insight: t('calendarView.selfCareFirst'),
    };
  }

  if (title.includes('class') || title.includes('workshop') || title.includes('lesson')) {
    return {
      persona: t('calendarView.nayanReflects'),
      insight: t('calendarView.growthInStretching'),
    };
  }

  return null;
}

export function generateIntentions(): Array<{
  id?: string;
  text: string;
  completed: boolean;
  insight?: string;
  insightPersona?: string;
}> {
  const today = new Date();
  const isWeekend = today.getDay() === 0 || today.getDay() === 6;

  if (isWeekend) {
    return [
      {
        text: t('calendarView.spendQualityTime'),
        completed: false,
        insight: t('calendarView.presenceOverProductivity'),
        insightPersona: 'FERNI',
      },
      { text: t('calendarView.restWithoutGuilt'), completed: false },
    ];
  }

  return [
    { text: t('calendarView.startWithIntention'), completed: false },
    { text: t('calendarView.oneThingAtATime'), completed: false },
    { text: t('calendarView.endDayWithGratitude'), completed: false },
  ];
}

export function generateMayaPatternNotice(weekData: WeekOverview | null): string | null {
  if (!weekData) return null;

  const totalMeetings = weekData.totalMeetings || 0;
  const busiestDay = weekData.busiestDay;

  if (totalMeetings > 15) {
    return t('calendarView.manyMeetingsNotice');
  }

  if (busiestDay && busiestDay.meetings > 5) {
    return t('calendarView.busiestDayPacked', {
      day: busiestDay.day,
      lightDay: weekData.lightestDay?.day || t('calendarView.anotherDay'),
    });
  }

  return null;
}
