import { formatDate as formatLocaleDate, getLocale, t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { ICONS } from './icons.js';
import type {
  FerniNotice,
  Gift,
  RelationshipPerson,
  TimelineItem,
  TimelineItemType,
} from './types.js';

export function getInitials(name: string): string {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export function getStrengthColor(score: number): string {
  if (score >= 70) return 'var(--persona-primary, var(--color-ferni))';
  if (score >= 40) return 'var(--nayan-primary, var(--color-nayan))';
  return 'var(--color-semantic-error, var(--color-error))';
}

export function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

export function formatDate(date: Date): string {
  return formatLocaleDate(date, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function monthAbbrev(date: Date): string {
  return formatLocaleDate(date, { month: 'short' }).toLocaleUpperCase(getLocale());
}

export function daysUntilLabel(daysUntil: number | undefined, exclaimToday = false): string {
  if (daysUntil === 0) return exclaimToday ? t('relationshipCard.todayExclaim') : t('common.today');
  return daysUntil === 1 ? t('relationshipCard.tomorrow') : tp('relationshipCard.inDays', daysUntil ?? 0);
}

export function parseMonthDay(dateStr: string): [number, number] {
  const parts = dateStr.split('-');
  const [month, day] = parts.length === 3 ? [parts[1], parts[2]] : [parts[0], parts[1]];
  return [parseInt(month ?? '1', 10) - 1, parseInt(day ?? '1', 10)];
}

export function formatDateStr(dateStr: string): string {
  const [month, day] = parseMonthDay(dateStr);
  return formatLocaleDate(new Date(2000, month, day), { month: 'long', day: 'numeric' });
}

export function getMonthAbbrev(dateStr: string): string {
  return monthAbbrev(new Date(2000, parseMonthDay(dateStr)[0], 1));
}

export function getDayNumber(dateStr: string): string {
  const parts = dateStr.split('-');
  return parts.length === 3 ? (parts[2] ?? '1') : (parts[1] ?? '1');
}

export function groupTimelineByMonth(items: TimelineItem[]): Record<string, TimelineItem[]> {
  return items.reduce((acc, item) => {
    const date = new Date(item.date);
    const key = formatLocaleDate(date, { month: 'long', year: 'numeric' });
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {} as Record<string, TimelineItem[]>);
}

export function getTimelineIcon(type: TimelineItemType): string {
  const icons: Record<string, string> = {
    call: ICONS.phone,
    text: ICONS.message,
    email: ICONS.mail,
    video_call: ICONS.video,
    voice_message: ICONS.phone,
    hangout: ICONS.coffee,
    dinner: ICONS.coffee,
    activity: ICONS.users,
    trip: ICONS.mapPin,
    visit: ICONS.mapPin,
    gift_given: ICONS.gift,
    gift_received: ICONS.gift,
    card_sent: ICONS.mail,
    card_received: ICONS.mail,
    social_interaction: ICONS.users,
    meeting: ICONS.calendar,
    milestone: ICONS.star,
  };
  return icons[type] || ICONS.clock;
}

export function getNoticeIcon(type: string): string {
  switch (type) {
    case 'insight':
      return ICONS.lightbulb;
    case 'reminder':
      return ICONS.calendar;
    case 'suggestion':
      return ICONS.gift;
    case 'celebration':
      return ICONS.star;
    default:
      return ICONS.sparkles;
  }
}

function camelCase(snake: string): string {
  return snake.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
}

export function formatInteractionTitle(item: TimelineItem): string {
  const type = t(`relationshipCard.interactions.${camelCase(item.type)}`, t('relationshipCard.interactions.default'));
  if (item.direction === 'inbound') return t('relationshipCard.interactionInbound', { type });
  if (item.direction === 'outbound') return t('relationshipCard.interactionOutbound', { type });
  return type;
}

function upcomingDateNotice(date: { label?: string; type: string; daysUntil?: number }): string {
  const label = date.label || t(`relationshipCard.dateTypes.${date.type}`, date.type);
  if (date.daysUntil === 0) return t('relationshipCard.noticeDateToday', { label });
  if (date.daysUntil === 1) return t('relationshipCard.noticeDateTomorrow', { label });
  return tp('relationshipCard.noticeDateDays', date.daysUntil ?? 0, { label });
}

export function generateNotices(person: RelationshipPerson | null, gifts: Gift[]): FerniNotice[] {
  const notices: FerniNotice[] = [];
  if (!person) return notices;

  if (person.daysSinceContact && person.daysSinceContact > 14) {
    notices.push({
      id: 'reconnect',
      type: 'reminder',
      priority: 'medium',
      message: tp('relationshipCard.noticeReconnect', person.daysSinceContact),
      actionLabel: t('relationshipCard.noticeSendMessage'),
      actionType: 'send-message',
    });
  }

  const upcomingDate = (person.importantDates || []).find(
    (d) => d.daysUntil !== undefined && d.daysUntil >= 0 && d.daysUntil <= 7
  );
  if (upcomingDate) {
    notices.push({
      id: 'upcoming-date',
      type: 'reminder',
      priority: 'high',
      message: upcomingDateNotice(upcomingDate),
    });
  }

  const lastGift = gifts.find((g) => g.direction === 'given');
  if (lastGift?.reaction) {
    notices.push({
      id: 'last-gift',
      type: 'insight',
      priority: 'low',
      message: t(`relationshipCard.noticeLastGift.${lastGift.reaction}`, { item: lastGift.item }),
    });
  }

  if (person.strengthTrend === 'growing') {
    notices.push({
      id: 'growing',
      type: 'celebration',
      priority: 'low',
      message: t('relationshipCard.noticeGrowing', { name: person.name }),
    });
  }

  return notices.slice(0, 3);
}
