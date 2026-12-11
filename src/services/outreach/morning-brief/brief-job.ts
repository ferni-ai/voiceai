/**
 * Alex's morning brief by text, at 08:00 in each person's own zone (texts are
 * held until quiet hours end at 08:00). When quiet hours saved in the menu hold
 * 08:00 (QUIET_HOURS_FROM_PREFS), it moves to the hour they end, if before noon.
 * Off unless MORNING_BRIEF=on, then only for MORNING_BRIEF_USERS (comma
 * separated) and cohort members with the flag (usersWithFlag). Rides the calendar-briefing job, every 15 minutes.
 *
 * No stored time zone means no brief: a UTC guess would text someone at night.
 * One a local day: a Firestore claim (kind morning-brief, apart from the push
 * brief's), freed when nothing went, and sendGuardedText refuses a second
 * within 20 hours. The text goes only to their own verified number, never
 * after STOP or with texts off; when it can't, the same words go as a push
 * from Alex. Each run logs its counts and why each person was skipped.
 *
 * @module services/outreach/morning-brief/brief-job
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { logJobRun } from '../../../utils/job-run.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { wallTimeIn, zonedWallTimeToUtc, type WallTime } from '../../../utils/time-zone.js';
import type { BriefingClaimStore } from '../../../tasks/scheduled/calendar-briefing-job.js';
import type { CheckinItemRef } from '../checkin-replies.js';
import type { GuardedText, TextOutcome } from '../guarded-text.js';
import { firstName } from '../proactive-channels/pondered-triggers.js';
import { timezoneOf } from '../proactive-channels/proactive-tick.js';
import { isUserQuiet, quietEndsAt, savedQuietHours, type QuietHoursUser } from '../quiet-hours.js';
import { composeMorningBriefSegments, joinSegments, type MorningBriefInput } from './compose.js';
import { storedTextForOwner } from '../../../tools/domains/proactive/outreach/index.js';
import { compileOutreachMessage, isOutreachVoiceCompilerOn } from '../outreach-voice-compiler.js';
import { freshDay, type DayRefs, type DropReason, type FreshnessReads } from './freshness.js';
import {
  applyBriefItemCadence,
  type BriefItemLedgerStore,
  type CadenceDropReason,
} from '../../stores/brief-item-ledger.js';

const log = createLogger({ module: 'MorningBrief' });

export const MORNING_BRIEF_HOUR = 8;
/** A brief moved past saved quiet hours is sent before this local hour, or not that day. */
export const MORNING_BRIEF_LATEST_HOUR = 12;
/** Longer than a scheduler retry, shorter than a day: one text a morning. */
export const MORNING_BRIEF_GAP_MS = 20 * 60 * 60 * 1000;
const ALEX = 'alex-chen';

type BriefDropReason = DropReason | CadenceDropReason | 'task-stale';

/** `refs` says where each item came from, for the freshness gate; without it nothing is dropped. */
export type DayItems = Omit<MorningBriefInput, 'timeZone' | 'name'> & {
  refs?: DayRefs;
  dropped?: Partial<Record<BriefDropReason, number>>;
};

export interface MorningBriefDeps {
  env: Env;
  /** Uids whose cohort flags turn MORNING_BRIEF on. */
  cohortUsers: () => Promise<string[]>;
  /** bogle_users/{uid}, for their zone, name and quiet hours. */
  userDoc: (userId: string) => Promise<Record<string, unknown> | undefined>;
  /** Today in their zone: calendar, reminders, open tasks and commitments. */
  readDay: (
    userId: string,
    user: Record<string, unknown>,
    zone: string,
    now: Date
  ) => Promise<DayItems>;
  claims: BriefingClaimStore | null;
  /** MORNING_BRIEF_FRESHNESS (default on): drops todos already dealt with (freshness.ts). */
  freshness?: FreshnessReads;
  /** Per-item surfacing ledger enforcing 48h -> 96h backoff and max-3-mentions cap. */
  ledger?: BriefItemLedgerStore;
  sendText: (t: GuardedText) => Promise<TextOutcome>;
  sendPush: (
    userId: string,
    push: { title: string; body: string; personaId: string; data: Record<string, unknown> }
  ) => Promise<boolean>;
}

export interface MorningBriefReport {
  checked: number;
  sent: number;
  skipped: number;
  reasons: Record<string, number>;
  /** Sent as a push instead, by why the text didn't go. */
  pushedInstead: Record<string, number>;
  /** Items in the briefs written, by section; counts only. */
  segments: { events: number; due: number; open: number };
  /** Items the freshness, staleness, and cadence gates left out, by why; counts only. */
  dropped: Partial<Record<BriefDropReason, number>>;
}

export function morningBriefUsers(env: Env): string[] {
  return (env.MORNING_BRIEF_USERS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Everyone who gets the text brief: the env list, then cohort members. Empty while off. */
export async function morningBriefRecipients(
  deps: Pick<MorningBriefDeps, 'env' | 'cohortUsers'>
): Promise<string[]> {
  if (!flagOn('MORNING_BRIEF', deps.env)) return [];
  return [...new Set([...morningBriefUsers(deps.env), ...(await deps.cohortUsers())])];
}

const pad = (n: number): string => String(n).padStart(2, '0');
const HOUR_MS = 60 * 60 * 1000;

/**
 * The brief's hour: 08:00 local, or, when their saved quiet hours hold 08:00, the hour from
 * when those end that day (before MORNING_BRIEF_LATEST_HOUR). Never earlier than 08:00.
 */
function inBriefHour(user: Record<string, unknown>, zone: string, local: WallTime, now: Date) {
  if (local.hour === MORNING_BRIEF_HOUR) return true;
  const saved = savedQuietHours(user);
  if (!saved) return false;
  const eight = zonedWallTimeToUtc({ ...local, hour: MORNING_BRIEF_HOUR, minute: 0 }, zone);
  // `now` in the hour from `opens` puts `opens` on today's date, at or after 08:00.
  const opens = quietEndsAt(eight, saved.window, saved.zones);
  const inHour = now >= opens && now.getTime() < opens.getTime() + HOUR_MS;
  // Sent before MORNING_BRIEF_LATEST_HOUR, not just opened before it: a window ending at 11:50
  // gives a run at 12:00, and that brief is skipped.
  return inHour && local.hour < MORNING_BRIEF_LATEST_HOUR;
}

const NO_STORED_SECTIONS = { reminders: [], tasks: [], commitments: [] } as const;
type PutBack = (brief: MorningBriefInput) => MorningBriefInput;

/** Each stored piece of `input`, in brief order, as a step that puts it back: titles, then items. */
function piecesOf(input: MorningBriefInput): PutBack[] {
  const titles = input.events.map((event, i): PutBack => (brief) => ({
    ...brief,
    events: brief.events.map((e, j) => (j === i ? event : e)),
  }));
  const items = (['reminders', 'tasks', 'commitments'] as const).flatMap((list) =>
    input[list].map((item): PutBack => (brief) => ({ ...brief, [list]: [...brief[list], item] }))
  );
  return [...titles, ...items];
}

/**
 * OWNER_OUTREACH_STORED_TEXT_SCREEN: the brief that is sent passes the screen as sent, not
 * only item by item (default-deps.ts readDay screens each item early): the brief joins
 * items, and two that pass alone can read as one instruction together. What is screened is
 * the same segments (compose.ts) with its own clock times written as "at", every title and
 * item verbatim. When the full brief trips, it is built back up from every event by time
 * only, adding each title, then each reminder, task and commitment, in order, and keeping
 * each only if the brief with it still passes: only what trips it is left out. With nothing
 * that passes, a count of today's events, which holds no stored text.
 */
export function briefToSend(input: MorningBriefInput, userId: string, env: Env): string | null {
  const passes = (text: string | null): boolean =>
    text !== null && storedTextForOwner([text], { site: 'morning-brief', userId }, env);
  const sendable = (step: MorningBriefInput): string | null => {
    const segments = composeMorningBriefSegments(step);
    return segments && passes(joinSegments(segments, 'at')) ? joinSegments(segments) : null;
  };
  if (!composeMorningBriefSegments(input)) return null;
  const full = sendable(input);
  if (full !== null) return full;
  let kept: MorningBriefInput = { ...input, events: input.events.map((e) => ({ ...e, invite: true })), ...NO_STORED_SECTIONS }; // prettier-ignore
  let text = sendable(kept);
  for (const putBack of piecesOf(input)) {
    const next = putBack(kept);
    const withIt = sendable(next);
    if (withIt === null) continue;
    kept = next;
    text = withIt;
  }
  if (text !== null) return text;
  const n = input.events.length;
  const count = n ? `Morning, it's Alex. You have ${n} ${n === 1 ? 'thing' : 'things'} on your calendar today.` : null; // prettier-ignore
  return passes(count) ? count : null;
}

/** MORNING_BRIEF_RUN. nothing-today with commitments off: only calendar, reminders and tasks counted. */
function logBriefRun(report: MorningBriefReport, composed: number, env: Env): void {
  const counts = { considered: report.checked, eligible: composed, sent: report.sent };
  const { segments, dropped } = report;
  logJobRun(
    log,
    'MORNING_BRIEF',
    { ...counts, skippedBy: report.reasons },
    {
      segments,
      dropped,
      enabled: flagOn('MORNING_BRIEF', env),
      commitments: flagOn('MORNING_BRIEF_COMMITMENTS', env) ? 'on' : 'off',
    }
  );
}

/** Runs freshness + per-item cadence gates and stamps any newly retired items. */
async function prepareBriefDay(
  userId: string,
  read: DayItems,
  deps: Pick<MorningBriefDeps, 'env' | 'freshness' | 'ledger'>,
  now: Date
) {
  const fresh =
    deps.freshness && flagOn('MORNING_BRIEF_FRESHNESS', deps.env)
      ? await freshDay(userId, read, deps.freshness, now)
      : { day: read, dropped: {}, spent: [] };
  const cadence = deps.ledger
    ? await applyBriefItemCadence(userId, fresh.day, deps.ledger, now)
    : {
        day: fresh.day,
        dropped: {},
        surfacedRefs: [],
        retireRefs: [],
        hasFinalCheck: false,
      };
  if (cadence.retireRefs.length > 0 && deps.ledger) {
    await deps.ledger.markRetired(userId, cadence.retireRefs, now).catch((e: unknown) => {
      log.warn(
        { count: cadence.retireRefs.length, error: String(e) },
        'Morning brief retire stamp failed'
      );
    });
  }
  const allDrops: Array<Partial<Record<BriefDropReason, number>> | undefined> = [
    read.dropped,
    fresh.dropped,
    cadence.dropped,
  ];
  const spend = () =>
    deps.freshness?.consume(userId, fresh.spent).catch((e: unknown) => {
      log.warn({ error: String(e) }, 'Morning brief mentions not spent');
    });
  const recordSurfaced = () =>
    cadence.surfacedRefs.length > 0
      ? deps.ledger?.recordSurfaced(userId, cadence.surfacedRefs, now).catch((e: unknown) => {
          log.warn(
            { count: cadence.surfacedRefs.length, error: String(e) },
            'Morning brief ledger write failed'
          );
        })
      : undefined;
  return {
    day: cadence.day,
    hasFinalCheck: cadence.hasFinalCheck,
    spentCount: fresh.spent.length,
    allDrops,
    spend,
    recordSurfaced,
  };
}

function tallyPreparedDrops(
  allDrops: ReadonlyArray<Record<string, number> | undefined>,
  into: Record<string, number>
): number {
  let total = 0;
  for (const drops of allDrops) {
    for (const [why, n] of Object.entries(drops ?? {})) {
      if (!n) continue;
      total += n;
      into[why] = (into[why] ?? 0) + n;
    }
  }
  return total;
}

function compileBriefCopy(
  rawBody: string,
  userName: string | undefined,
  channel: 'sms' | 'push',
  compilerOn: boolean
): string {
  if (!compilerOn) return rawBody;
  return compileOutreachMessage({
    personaId: ALEX,
    channel,
    surface: 'morning-brief',
    draft: rawBody,
    userName,
  }).text;
}

/** One pass over the recipients. Returns who they are, so the push brief can skip them. */
export async function runMorningBriefs(
  deps: MorningBriefDeps,
  now: Date
): Promise<{ recipients: string[]; report: MorningBriefReport }> {
  const report: MorningBriefReport = {
    checked: 0,
    sent: 0,
    skipped: 0,
    reasons: {},
    pushedInstead: {},
    segments: { events: 0, due: 0, open: 0 },
    dropped: {},
  };
  const count = (into: Record<string, number>, reason: string, n = 1): void => {
    into[reason] = (into[reason] ?? 0) + n;
  };
  const skip = (reason: string): void => {
    report.skipped++;
    count(report.reasons, reason);
  };
  const recipients = await morningBriefRecipients(deps);
  /** People a brief was written for (sent, or held after composing). */
  let composed = 0;

  for (const userId of recipients) {
    report.checked++;
    let claimed: string | null = null;
    const release = async (reason: string): Promise<void> => {
      skip(reason);
      if (claimed) await deps.claims?.release(userId, claimed, 'morning-brief');
    };
    try {
      const user = (await deps.userDoc(userId)) ?? {};
      const zone = timezoneOf(user);
      if (!zone) {
        skip('no-timezone');
        continue;
      }
      const local = wallTimeIn(now, zone);
      if (!inBriefHour(user, zone, local, now)) {
        skip('not-8am');
        continue;
      }
      if (isUserQuiet(user as QuietHoursUser, now)) {
        skip('quiet-hours');
        continue;
      }
      if (!deps.claims) {
        skip('no-claim-store');
        continue;
      }
      const dateKey = `${local.year}-${pad(local.month)}-${pad(local.day)}`;
      if (!(await deps.claims.claim(userId, dateKey, 'morning-brief'))) {
        skip('already-sent');
        continue;
      }
      claimed = dateKey;

      const read = await deps.readDay(userId, user, zone, now);
      const prepared = await prepareBriefDay(userId, read, deps, now);
      const userDrops = tallyPreparedDrops(prepared.allDrops, report.dropped);
      const { day } = prepared;
      const userName = firstName(user);
      const rawBody = briefToSend(
        {
          ...day,
          ...(prepared.hasFinalCheck ? { finalCheck: true } : {}),
          timeZone: zone,
          name: userName,
        },
        userId,
        deps.env
      );
      if (!rawBody) {
        if (prepared.spentCount > 0) await prepared.spend();
        await release(userDrops > 0 ? 'all-stale' : 'nothing-today');
        continue;
      }
      const compilerOn = isOutreachVoiceCompilerOn(deps.env);
      const body = compileBriefCopy(rawBody, userName, 'sms', compilerOn);
      composed++;
      report.segments.events += day.events.length;
      report.segments.due += day.reminders.length;
      report.segments.open += day.tasks.length + day.commitments.length;
      const itemRefs: CheckinItemRef[] = day.refs
        ? [
            ...day.refs.reminders.flatMap((r): CheckinItemRef[] =>
              r ? [{ store: 'reminders', ref: r.ref }] : []
            ),
            ...day.refs.tasks.flatMap((r): CheckinItemRef[] =>
              r ? [{ store: 'tasks', ref: r.ref }] : []
            ),
            ...day.refs.commitments.flatMap((r): CheckinItemRef[] =>
              r ? [{ store: 'commitments', ref: r.ref }] : []
            ),
          ]
        : [];
      const text = await deps.sendText({
        userId,
        body,
        kind: 'morning-brief',
        refId: `morning-brief:${dateKey}`,
        minGapMs: MORNING_BRIEF_GAP_MS,
        personaId: ALEX,
        ...(itemRefs.length > 0 ? { itemRefs } : {}),
      });
      if (text.sent) {
        report.sent++;
        await prepared.spend();
        await prepared.recordSurfaced();
        continue;
      }
      // Already texted this morning (a lost claim): a push now would be a second
      // brief, and the claim stays so later runs today stop here.
      if (text.reason === 'recently-sent') {
        skip('recently-sent');
        continue;
      }
      const pushBody = compileBriefCopy(rawBody, userName, 'push', compilerOn);
      const pushed = await deps.sendPush(userId, {
        title: 'Morning from Alex',
        body: pushBody,
        personaId: ALEX,
        data: { action: 'morning_brief' },
      });
      if (!pushed) {
        await release('no-channel');
        continue;
      }
      report.sent++;
      await prepared.spend();
      await prepared.recordSurfaced();
      count(report.pushedInstead, text.reason);
    } catch (error) {
      log.error({ userId, error: String(error) }, 'Morning brief failed');
      await release('error').catch((e: unknown) => {
        log.warn({ userId, error: String(e) }, 'Morning brief claim not released');
      });
    }
  }

  log.info(report, 'Morning brief run complete');
  logBriefRun(report, composed, deps.env);
  return { recipients, report };
}
