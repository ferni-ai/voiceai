/**
 * Guarded Calendar Write Gateway (`L3:agency`).
 *
 * Single policy-enforced entry point for calendar event creation (`createEvent`).
 * Routes writes through `UnifiedActionGate` when `UNIFIED_ACTION_GATE=on`
 * (failing closed on unverified/crisis/erasing/minorHeld/rate-limit/unconfirmed
 * calls) while preserving legacy behavior byte-identically when the flag is off.
 *
 * @module services/calendar/guarded-calendar-gateway
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { CalendarEvent, CreateEventInput } from './calendar-service.js';
import { bridgeConfirmedOutboundExecution } from '../actions/action-gate-bridge.js';
import type { UnifiedActionGate } from '../actions/action-gate.js';
import type { ConfirmationMethod } from '../actions/action-hash.js';
import type { ActionSafetyState } from '../actions/action-policy.js';

const log = createLogger({ module: 'guarded-calendar-gateway' });

async function loadCalendarService(): Promise<typeof import('./calendar-service.js')> {
  return import('./calendar-service.js');
}

export interface GuardedCalendarWriteOptions {
  readonly calendarId?: string;
  readonly toolId?: string;
  readonly confirmed?: boolean;
  readonly confirmMethod?: ConfirmationMethod;
  readonly safety?: ActionSafetyState;
  readonly gate?: UnifiedActionGate;
  readonly env?: Env;
}

const DEFAULT_CALENDAR_ID = 'primary';

function defaultOwnerSafety(): ActionSafetyState {
  return { speakerVerified: true, actorKind: 'owner' };
}

/**
 * Create a calendar event through `UnifiedActionGate` (when `UNIFIED_ACTION_GATE=on`).
 * Returns `null` when blocked by policy.
 */
export async function createGuardedCalendarEvent(
  userId: string,
  event: CreateEventInput,
  options: GuardedCalendarWriteOptions = {}
): Promise<CalendarEvent | null> {
  const calendarId = options.calendarId ?? DEFAULT_CALENDAR_ID;
  const invokeCreate = async () => {
    const svc = await loadCalendarService();
    return options.calendarId !== undefined
      ? svc.createEvent(userId, event, options.calendarId)
      : svc.createEvent(userId, event);
  };
  const bridged = await bridgeConfirmedOutboundExecution(
    {
      toolId: options.toolId ?? 'createCalendarEvent',
      userId,
      args: {
        title: event.title,
        startTime: event.startTime.toISOString(),
        endTime: event.endTime?.toISOString(),
        calendarId,
      },
      confirmed: options.confirmed ?? true,
      confirmMethod: options.confirmMethod,
      safety: options.safety ?? defaultOwnerSafety(),
      gate: options.gate,
      env: options.env,
    },
    invokeCreate
  );

  if (bridged.delegated) {
    if (!bridged.executed) {
      log.warn(
        { userId: userId.slice(0, 8), reasonCode: bridged.reasonCode, tier: bridged.tier },
        'Calendar event creation blocked by UnifiedActionGate'
      );
      return null;
    }
    return bridged.value ?? null;
  }

  return invokeCreate();
}
