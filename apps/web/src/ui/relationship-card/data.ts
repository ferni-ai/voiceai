import { t } from '../../i18n/index.js';
import { apiFetch } from '../../utils/api-helpers.js';
import { createLogger } from '../../utils/logger.js';
import { toast } from '../whisper.ui.js';
import { formatInteractionTitle, generateNotices } from './helpers.js';
import type { Gift, RelationshipCardState, TimelineItem } from './types.js';

const log = createLogger('RelationshipCard');

interface RawCalendarEvent {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  location?: string;
  attendees?: string[];
}

export async function loadRelationshipData(
  contactId: string,
  state: RelationshipCardState,
  onComplete: () => void
): Promise<void> {
  state.isLoading = true;

  try {
    const personRes = await apiFetch(`/api/contacts/${contactId}`);
    if (personRes.ok) {
      const personData = await personRes.json();
      state.person = personData.contact || personData;
    } else {
      log.warn({ contactId, status: personRes.status }, 'Could not load contact details');
    }

    const timelineRes = await apiFetch(`/api/contacts/${contactId}/interactions`);
    if (timelineRes.ok) {
      const timelineData = await timelineRes.json();
      state.timeline = (timelineData.interactions || []).map((item: TimelineItem) => ({
        ...item,
        title: formatInteractionTitle(item),
      }));
    } else {
      state.timeline = [];
    }

    const giftsRes = await apiFetch(`/api/gifts/${encodeURIComponent(contactId)}`);
    if (giftsRes.ok) {
      const giftsData = await giftsRes.json();
      state.gifts = [
        ...(giftsData.given || []).map((g: Gift) => ({ ...g, direction: 'given' as const })),
        ...(giftsData.received || []).map((g: Gift) => ({ ...g, direction: 'received' as const })),
      ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    } else {
      state.gifts = [];
    }

    if (state.person?.email) {
      try {
        const calendarRes = await apiFetch(`/api/calendar/with/${encodeURIComponent(state.person.email)}`);
        if (calendarRes.ok) {
          const calendarData = await calendarRes.json();
          state.sharedCalendar = {
            upcoming: (calendarData.upcoming || []).map((e: RawCalendarEvent) => ({
              id: e.id,
              title: e.title,
              date: new Date(e.startTime),
              endDate: new Date(e.endTime),
              location: e.location,
              type: 'upcoming' as const,
              attendees: e.attendees,
            })),
            past: (calendarData.past || []).map((e: RawCalendarEvent) => ({
              id: e.id,
              title: e.title,
              date: new Date(e.startTime),
              endDate: new Date(e.endTime),
              location: e.location,
              type: 'past' as const,
              attendees: e.attendees,
            })),
          };

          const nextMeeting = state.sharedCalendar.upcoming[0];
          if (nextMeeting) {
            const today = new Date();
            const meetingDate = new Date(nextMeeting.date);
            state.sharedCalendar.nextMeetingDaysUntil = Math.ceil(
              (meetingDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
            );
          }
        }
      } catch (calError) {
        log.debug('Could not fetch shared calendar:', calError);
        state.sharedCalendar = null;
      }
    }

    if (state.person) {
      state.notices = generateNotices(state.person, state.gifts);
    }
  } catch (error) {
    log.error({ error: String(error), contactId }, 'Failed to load relationship data');
    toast.error(t('toasts.couldNotLoadRelationship'));
  } finally {
    state.isLoading = false;
    onComplete();
  }
}
