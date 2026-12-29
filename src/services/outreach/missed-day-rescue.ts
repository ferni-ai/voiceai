/**
 * Missed-day rescue (MISSED_DAY_RESCUE, issue #6542; move 21 of the second frontier list).
 * The day after one missed planned day of a habit someone keeps, Maya's note is about coming
 * back today, never about the miss: no counts, no streak, no "missed". In the 2021 gym
 * megastudy, rewarding the return after a missed workout worked best of 54 programmes.
 *
 * Off: the daily job runs setback recovery exactly as before (3+ days missed after a 5+ day
 * streak, only when the server's hour is 14 to 17, with a message about the gap). On: the
 * rescue goes first, the hour window is dropped (the job runs once a day, at 10 AM in Los
 * Angeles, which is 17 or 18 on the server), and a setback also gets the come-back words.
 * Every come-back note is held inside the quiet window after a crisis (crisisQuietNow).
 *
 * @module services/outreach/missed-day-rescue
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { isPlannedOn } from '../habits/index.js';
import { getProductivityStore } from '../stores/productivity-store.js';
import type { HabitData, HabitLogData } from '../stores/productivity-store.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { crisisQuietNow } from '../safety/index.js';
import type { OutreachPriority } from './decision-engine.js';
import {
  checkSetbackRecoveryNeeded,
  publishSetbackRecoveryTrigger,
} from './maya-habit-outreach.js';
import { publishOutreachTrigger } from './trigger-publisher.js';

const log = createLogger({ module: 'MissedDayRescue' });

function missedDayRescueOn(env: Env = process.env): boolean {
  return flagOn('MISSED_DAY_RESCUE', env);
}

/** Done this many times in the week before the miss: a routine worth rescuing. */
const MIN_RECENT_DONE = 2;

interface RescueCandidate {
  readonly habitId: string;
  readonly habitName: string;
}

function dayStart(date: Date, daysBack = 0): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysBack);
  return d;
}

/** Local day starts (ms) on which the habit was logged done, as the habit stores count days. */
function doneDays(habitId: string, logs: readonly HabitLogData[]): Set<number> {
  return new Set(
    logs
      .filter((l) => l.habitId === habitId && l.completed)
      .map((l) => dayStart(new Date(l.date)).getTime())
  );
}

/**
 * The first active habit whose planned day yesterday was missed for the first time: not done
 * yesterday or yet today, the planned day before that was done, and it was done at least twice
 * in the week before yesterday. One rescue per person per day, so only the first is returned.
 */
function findMissedDayRescue(
  habits: readonly HabitData[],
  logs: readonly HabitLogData[],
  now: Date
): RescueCandidate | null {
  const today = dayStart(now).getTime();
  const yesterday = dayStart(now, 1);
  for (const habit of habits) {
    if (!habit.isActive || !isPlannedOn(habit, yesterday)) continue;
    const done = doneDays(habit.id, logs);
    if (done.has(today) || done.has(yesterday.getTime())) continue;
    const recentDone = [2, 3, 4, 5, 6, 7, 8].filter((back) =>
      done.has(dayStart(now, back).getTime())
    ).length;
    if (recentDone >= MIN_RECENT_DONE && plannedDayBeforeWasDone(habit, done, now)) {
      return { habitId: habit.id, habitName: habit.name };
    }
  }
  return null;
}

/** Whether the planned day closest before yesterday was done, so yesterday is the first miss. */
function plannedDayBeforeWasDone(habit: HabitData, done: Set<number>, now: Date): boolean {
  for (let back = 2; back <= 8; back++) {
    const day = dayStart(now, back);
    if (isPlannedOn(habit, day)) return done.has(day.getTime());
  }
  return false;
}

/** Words about today and the smallest version. No counts, streaks or misses. */
const COME_BACK_LINES: ReadonlyArray<(habit: string) => string> = [
  (habit) => `Today's a good day for "${habit}". Even two minutes counts.`,
  (habit) => `How about "${habit}" today? The smallest version is plenty.`,
  (habit) => `Room for "${habit}" today? Start small, that's the whole trick.`,
];

/** The come-back note for a habit, one of three by the day of the month. */
function comeBackLine(habitName: string, now: Date): string {
  const line = COME_BACK_LINES[now.getDate() % COME_BACK_LINES.length] ?? COME_BACK_LINES[0];
  return line(habitName);
}

/** The quiet window after a crisis holds every come-back note. Unreadable counts as quiet. */
async function inCrisisQuiet(userId: string): Promise<boolean> {
  try {
    return await crisisQuietNow(getFirestoreDb(), userId);
  } catch (error) {
    // Only the error's name: its message could name the record it failed to read.
    const errorName = error instanceof Error ? error.name : 'unknown';
    log.warn({ errorName }, 'MISSED_DAY_RESCUE quiet-window read failed; holding the note');
    return true;
  }
}

type SetbackOutreachType = 'missed_day_rescue' | 'setback_recovery';

async function publishComeBack(
  userId: string,
  habit: RescueCandidate,
  outreachType: SetbackOutreachType,
  now: Date
): Promise<boolean> {
  if (await inCrisisQuiet(userId)) {
    log.info({ outreachType, held: 'quiet_window' }, 'MISSED_DAY_RESCUE_HELD');
    return false;
  }
  const result = await publishOutreachTrigger({
    userId,
    type: 'habit_check',
    priority: 'medium' as OutreachPriority,
    reason: comeBackLine(habit.habitName, now),
    personaId: 'maya-santos',
    context: {
      metadata: {
        habitId: habit.habitId,
        habitName: habit.habitName,
        triggerSource: 'missed-day-rescue',
        outreachType,
      },
    },
  });
  log.info({ outreachType, sent: result.success }, 'MISSED_DAY_RESCUE_PUBLISHED');
  return result.success;
}

/**
 * The daily job's setback step: at most one note per person per day. Returns the outreach
 * type sent, or null. Off, this is the setback recovery the job always ran.
 */
export async function sendSetbackOrRescue(
  userId: string,
  hour: number,
  now: Date = new Date(),
  env: Env = process.env
): Promise<'missed_day_rescue' | 'setback_recovery' | null> {
  if (!missedDayRescueOn(env)) {
    if (hour < 14 || hour > 17) return null;
    const setbacks = await checkSetbackRecoveryNeeded(userId);
    if (setbacks.length === 0) return null;
    const setback = setbacks[0];
    const sent = await publishSetbackRecoveryTrigger(
      userId,
      setback.habitId,
      setback.habitName,
      setback.daysMissed,
      setback.previousStreak
    );
    return sent ? 'setback_recovery' : null;
  }
  const store = getProductivityStore();
  await store.loadUserData(userId);
  const rescue = findMissedDayRescue(
    store.getUserHabits(userId),
    store.getUserHabitLogs(userId),
    now
  );
  if (rescue) {
    return (await publishComeBack(userId, rescue, 'missed_day_rescue', now))
      ? 'missed_day_rescue'
      : null;
  }
  const setbacks = await checkSetbackRecoveryNeeded(userId);
  if (setbacks.length === 0) return null;
  return (await publishComeBack(userId, setbacks[0], 'setback_recovery', now))
    ? 'setback_recovery'
    : null;
}
