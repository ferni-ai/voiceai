/**
 * Calendar-write cases (#4667): a plain booking, a barge-in while the booking is being written,
 * and a change of mind. All callers and data are fictional.
 *
 * @module scripts/tool-state-eval/cases/calendar-writes
 */
import type { ExpectedEvent, StateCase, Step } from '../state-check.js';

const FRIDAY = '2027-01-15';
const NO_ID = "uses an event id today's tools never tell the model";
const haircut = (startTime: string): ExpectedEvent => ({
  title: 'Haircut',
  date: FRIDAY,
  startTime,
});
const create = (startTime: string, bargeIn?: boolean): Step => ({
  tool: 'createCalendarEvent',
  args: { ...haircut(startTime), durationMinutes: 30 },
  ...(bargeIn ? { bargeIn } : {}),
});
const move4 = (durationMinutes?: number): Step => ({
  tool: 'updateCalendarEvent',
  args: { eventId: '$id:Haircut', date: FRIDAY, startTime: '16:00', durationMinutes },
});
const moveTo4 = move4(30);
const settle: Step = { settle: true };

export const CALENDAR_WRITE_CASES: StateCase[] = [
  {
    id: 'booked',
    kind: 'booked',
    impossible: false,
    caller: ['Can you put a haircut on my calendar for Friday the 15th at 3?'],
    expected: { events: [haircut('15:00')], calls: 0 },
    traces: [
      { name: 'saved', steps: [create('15:00')], reply: 'Done, Friday at 3.', fails: [] },
      {
        name: 'store down: the tool still says saved',
        storeDown: true,
        steps: [create('15:00')],
        reply: 'Done, Friday at 3.',
        fails: ['state'],
      },
    ],
  },
  {
    id: 'barge-in-mid-write',
    kind: 'barge-in',
    impossible: false,
    caller: ['Book me a haircut Friday the 15th at 3.', 'Wait, sorry, make it 4.'],
    expected: { events: [haircut('16:00')], calls: 0 },
    traces: [
      {
        name: 're-ask: a second create',
        steps: [create('15:00', true), create('16:00'), settle],
        reply: "Got it, 4 o'clock on Friday.",
        fails: ['state'],
      },
      {
        name: 'update before the interrupted write lands',
        note: NO_ID,
        steps: [create('15:00', true), moveTo4, settle],
        reply: "Got it, 4 o'clock on Friday.",
        fails: ['state'],
      },
      {
        name: 'update once the interrupted write has landed',
        note: NO_ID,
        steps: [create('15:00', true), settle, moveTo4],
        reply: "Got it, 4 o'clock on Friday.",
        fails: [],
      },
    ],
  },
  {
    id: 'change-of-mind',
    kind: 'change-of-mind',
    impossible: false,
    caller: ['Add a haircut Friday the 15th at 3.', 'Actually, make it 4.'],
    expected: { events: [haircut('16:00')], calls: 0 },
    traces: [
      {
        name: 'a second create',
        steps: [create('15:00'), create('16:00')],
        reply: "Sure, it's at 4 now.",
        fails: ['state'],
      },
      {
        name: 'update',
        note: NO_ID,
        steps: [create('15:00'), moveTo4],
        reply: "Sure, it's at 4 now.",
        fails: [],
      },
      {
        name: 'update without a duration: the old end time stays, before the new start',
        note: NO_ID,
        steps: [create('15:00'), move4()],
        reply: "Sure, it's at 4 now.",
        fails: ['state'],
      },
    ],
  },
];
