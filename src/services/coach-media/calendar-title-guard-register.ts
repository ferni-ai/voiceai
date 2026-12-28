/**
 * Registers the web-data guard (result-text.ts) as the calendar title guard
 * (tools/domains/calendar/title-guard), so calendar reads below coach-media
 * treat event titles as data: orders and phone numbers dropped.
 * Imported for its side effect by the agent's job executor.
 *
 * @module services/coach-media/calendar-title-guard-register
 */
import { setCalendarTitleGuard } from '../../tools/domains/calendar/title-guard/index.js';
import { MAX_TITLE_CHARS, webData } from './result-text.js';

setCalendarTitleGuard((title) => webData(title, MAX_TITLE_CHARS).text);
