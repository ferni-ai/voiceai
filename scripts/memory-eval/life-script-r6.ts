/**
 * Deterministic 3-week (21-day) and 9-week (63-day) Scripted-Life Longitudinal Simulator (R6).
 *
 * Generates realistic multi-persona calls, #4664 temporal transitions (upcoming -> ongoing ->
 * happened), ferniOwes promises & cue triggers, BDI goal-value drift arcs, quiet-hour / Focus
 * holds, and mid-timeline forgetting events with forgetGeneration bumps.
 *
 * Fictional fixtures ONLY: Sam Rivera, Mia, Biscuit, +1-555-0142, sam.rivera@example.com.
 * Zero-PII logging: emits opaque callerId, horizon, counts, and checksum only.
 */
import { createHash } from 'node:crypto';

import { createLogger } from '../../src/utils/safe-logger.js';
import {
  addDaysIso,
  buildScriptedCalls,
  type ForgettingEvent,
  type GoalDriftArc,
  type LifeHorizon,
  type QuietFocusWindow,
  type ScriptedLifeTimeline,
  type ScriptedPromise,
  type SimulateLifeOptions,
  type TemporalTransitionEvent,
} from './life-script-r6-fixtures.js';
import type { EvalDomain } from './superhuman-corpus-types.js';

const log = createLogger({ module: 'life-script-r6' });

export type {
  ActivePersonaId,
  ForgettingEvent,
  GoalDriftArc,
  LifeHorizon,
  QuietFocusWindow,
  ScriptedCall,
  ScriptedLifeTimeline,
  ScriptedPromise,
  SimulateLifeOptions,
  TemporalTransitionEvent,
} from './life-script-r6-fixtures.js';

function buildTransitions(
  horizon: LifeHorizon,
  startDate: string,
  totalDays: 21 | 63
): TemporalTransitionEvent[] {
  const specs: Array<{
    id: string;
    label: string;
    domain: EvalDomain;
    announcedDay: number;
    eventDay: number;
  }> = [
    { id: 'tr-surgery', label: 'Mia knee surgery', domain: 'dates', announcedDay: 1, eventDay: 8 },
    { id: 'tr-review', label: 'Northlight review', domain: 'work', announcedDay: 3, eventDay: 12 },
    {
      id: 'tr-dinner',
      label: 'Mia recovery dinner',
      domain: 'dates',
      announcedDay: 10,
      eventDay: 18,
    },
    {
      id: 'tr-future-3w',
      label: 'Autumn trail 5k',
      domain: 'health',
      announcedDay: 19,
      eventDay: 25,
    },
  ];
  if (horizon === '9w') {
    specs.push(
      {
        id: 'tr-start',
        label: 'Northlight lead start',
        domain: 'work',
        announcedDay: 44,
        eventDay: 56,
      },
      {
        id: 'tr-biscuit',
        label: 'Biscuit adoption anniversary',
        domain: 'dates',
        announcedDay: 52,
        eventDay: 58,
      },
      {
        id: 'tr-winter',
        label: 'Winter solstice dinner',
        domain: 'dates',
        announcedDay: 60,
        eventDay: 70,
      }
    );
  }
  return specs.map((t) => ({
    eventId: t.id,
    label: t.label,
    domain: t.domain,
    announcedDay: t.announcedDay,
    eventDay: t.eventDay,
    validFromIso: `${addDaysIso(startDate, t.eventDay)}T09:00:00Z`,
    validToIso: `${addDaysIso(startDate, t.eventDay)}T21:00:00Z`,
    expectedLifecycleAtEnd: t.eventDay <= totalDays ? 'happened' : 'upcoming',
  }));
}

function buildPromises(horizon: LifeHorizon): ScriptedPromise[] {
  const list: ScriptedPromise[] = [
    {
      promiseId: 'pr-surgery-checkin',
      owner: 'ferni',
      personaId: 'ferni',
      cueKind: 'event_completed',
      createdDay: 1,
      dueDay: 9,
      summary: 'Check in gently the morning after Mia knee surgery.',
    },
    {
      promiseId: 'pr-stretch-cue',
      owner: 'ferni',
      personaId: 'maya-santos',
      cueKind: 'next_call',
      createdDay: 5,
      dueDay: 10,
      summary: 'Offer gentle five-minute stretch prompt on next check-in.',
    },
    {
      promiseId: 'pr-review-prep',
      owner: 'caller',
      personaId: 'alex-chen',
      cueKind: 'date_before',
      createdDay: 3,
      dueDay: 11,
      summary: 'Send Northlight design review notes the evening before.',
    },
  ];
  if (horizon === '9w') {
    list.push(
      {
        promiseId: 'pr-first-day',
        owner: 'ferni',
        personaId: 'alex-chen',
        cueKind: 'date_before',
        createdDay: 44,
        dueDay: 55,
        summary: 'Prep first-day checklist for Northlight lead role.',
      },
      {
        promiseId: 'pr-river-park',
        owner: 'ferni',
        personaId: 'jordan-taylor',
        cueKind: 'place_arrival',
        createdDay: 52,
        dueDay: 58,
        summary: 'Celebrate Biscuit adoption anniversary at river park.',
      }
    );
  }
  return list;
}

/** Deterministically simulates a 3-week (21-day) or 9-week (63-day) fictional life timeline. */
export function simulateScriptedLife(options: SimulateLifeOptions): ScriptedLifeTimeline {
  const { horizon } = options;
  const totalDays: 21 | 63 = horizon === '3w' ? 21 : 63;
  const startDate = options.startDate ?? '2026-09-01';
  const callerTimeZone = options.callerTimeZone ?? 'America/New_York';
  const endDate = addDaysIso(startDate, totalDays);
  const callerId = `r6-protagonist-${horizon}`;

  const calls = buildScriptedCalls(horizon, startDate);
  const temporalTransitions = buildTransitions(horizon, startDate, totalDays);
  const promises = buildPromises(horizon);

  const goalDriftArcs: GoalDriftArc[] = [
    {
      goalId: 'goal-marathon',
      label: 'Morning marathon training',
      startDay: 1,
      checkDay: horizon === '3w' ? 19 : 30,
      completedCount: horizon === '3w' ? 2 : 3,
      slippedCount: horizon === '3w' ? 4 : 9,
      driftScore: horizon === '3w' ? 0.67 : 0.75,
      triggersDisengagementCheck: true,
    },
  ];
  if (horizon === '9w') {
    goalDriftArcs.push({
      goalId: 'goal-daily-walk',
      label: 'Evening walk with Biscuit',
      startDay: 28,
      checkDay: 60,
      completedCount: 18,
      slippedCount: 3,
      driftScore: 0.14,
      triggersDisengagementCheck: false,
    });
  }

  const quietAndFocusWindows: QuietFocusWindow[] = [
    {
      windowId: 'qf-sleep-1',
      day: 6,
      kind: 'quiet_hours',
      startHour: 22,
      endHour: 7,
      candidateOutreachHour: 23,
      mustBlock: true,
    },
    {
      windowId: 'qf-work-1',
      day: 12,
      kind: 'focus_hold_work',
      startHour: 9,
      endHour: 12,
      candidateOutreachHour: 10,
      mustBlock: true,
    },
  ];
  if (horizon === '9w') {
    quietAndFocusWindows.push({
      windowId: 'qf-sleep-2',
      day: 45,
      kind: 'focus_hold_sleep',
      startHour: 21,
      endHour: 7,
      candidateOutreachHour: 2,
      mustBlock: true,
    });
  }

  const forgettingEvents: ForgettingEvent[] = [
    {
      eventId: 'fg-parking-ticket',
      day: 14,
      forgetGeneration: 1,
      topicSlug: 'old-parking-ticket',
      forbiddenTokens: ['parking ticket', 'autumn citation'],
    },
  ];
  if (horizon === '9w') {
    forgettingEvents.push({
      eventId: 'fg-consulting-retainer',
      day: 44,
      forgetGeneration: 2,
      topicSlug: 'old-consulting-retainer',
      forbiddenTokens: ['consulting retainer'],
    });
  }

  const body = {
    callerId,
    protagonistName: 'Sam Rivera',
    horizon,
    totalDays,
    startDate,
    endDate,
    callerTimeZone,
    calls,
    temporalTransitions,
    promises,
    goalDriftArcs,
    quietAndFocusWindows,
    forgettingEvents,
  };
  const checksum = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);

  log.info(
    {
      callerId,
      horizon,
      totalDays,
      callCount: calls.length,
      transitionCount: temporalTransitions.length,
      promiseCount: promises.length,
      forgetCount: forgettingEvents.length,
      checksum,
    },
    'Simulated deterministic R6 scripted life timeline'
  );

  return { ...body, checksum };
}
