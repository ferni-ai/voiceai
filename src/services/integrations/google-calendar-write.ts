/**
 * ActionGate- and Executable-Contract-verified Google Calendar write adapter.
 *
 * Respects CALENDAR_WRITE_TO_PROVIDER, routes every external create/update/delete
 * through UnifiedActionGate (T2 confirmation + SHA-256 payload hash), verifies
 * actual world state via verifyPostCondition(), and supports compensating undo.
 *
 * @module services/integrations/google-calendar-write
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getUnifiedActionGate, type UnifiedActionGate } from '../actions/action-gate.js';
import type { ActionProposalResult } from '../actions/action-gate-types.js';
import type { ConfirmationToken } from '../actions/action-hash.js';
import type { ActionSafetyState } from '../actions/action-policy.js';
import {
  createOnProvider,
  deleteOnProvider,
  updateOnProvider,
} from '../calendar/provider-writes.js';
import type { CalendarEvent } from '../calendar/types.js';
import {
  getEvents as getGoogleEvents,
  getValidAccessToken,
} from '../identity/google-calendar-oauth.js';
import { executeGatedProviderWrite, type ProviderWriteResult } from './adapter-contract.js';

const log = createLogger({ module: 'integration-google-calendar-write' });

export interface GoogleCalendarEventInput {
  readonly userId: string;
  readonly eventId?: string;
  readonly title: string;
  readonly startIso: string;
  readonly endIso: string;
  readonly description?: string;
  readonly location?: string;
  readonly safety: ActionSafetyState;
  readonly actionId?: string;
  readonly idempotencyKey?: string;
}

export interface GoogleCalendarWriteTransport {
  readonly createEvent: (
    userId: string,
    event: CalendarEvent
  ) => Promise<{ readonly ok: boolean; readonly externalId?: string }>;
  readonly updateEvent: (userId: string, event: CalendarEvent) => Promise<boolean>;
  readonly deleteEvent: (userId: string, externalId: string) => Promise<boolean>;
  readonly findEventById: (
    userId: string,
    externalId: string,
    windowStart: Date,
    windowEnd: Date
  ) => Promise<{ readonly exists: boolean; readonly startIso?: string; readonly endIso?: string }>;
}

function toUnifiedEvent(input: GoogleCalendarEventInput, externalId?: string): CalendarEvent {
  const now = new Date();
  return {
    id: externalId ?? input.eventId ?? `gcal_${now.getTime()}`,
    userId: input.userId,
    title: input.title,
    description: input.description,
    location: input.location,
    startTime: new Date(input.startIso),
    endTime: new Date(input.endIso),
    isAllDay: false,
    attendees: [],
    status: 'confirmed',
    source: 'google',
    externalId: externalId ?? input.eventId,
    syncStatus: 'pending',
    reminders: [],
    createdAt: now,
    updatedAt: now,
  };
}

function defaultGoogleTransport(): GoogleCalendarWriteTransport {
  return {
    createEvent: (userId, event) => createOnProvider(userId, 'google', event),
    updateEvent: (userId, event) => updateOnProvider(userId, 'google', event),
    deleteEvent: (userId, externalId) => deleteOnProvider(userId, 'google', externalId),
    findEventById: async (userId, externalId, windowStart, windowEnd) => {
      const accessToken = await getValidAccessToken(userId);
      if (!accessToken) return { exists: false };
      const events = await getGoogleEvents(accessToken, 'primary', windowStart, windowEnd);
      const found = events.find((e) => e.id === externalId);
      if (!found) return { exists: false };
      return {
        exists: true,
        startIso: found.start.dateTime ?? found.start.date,
        endIso: found.end.dateTime ?? found.end.date,
      };
    },
  };
}

function buildPayload(input: GoogleCalendarEventInput): Readonly<Record<string, unknown>> {
  return {
    provider: 'google',
    ...(input.eventId ? { eventId: input.eventId } : {}),
    title: input.title,
    startIso: input.startIso,
    endIso: input.endIso,
    ...(input.location ? { location: input.location } : {}),
  };
}

export class GoogleCalendarWriteAdapter {
  private readonly gate: UnifiedActionGate;
  private readonly transport: GoogleCalendarWriteTransport;
  private readonly env?: Env;

  constructor(
    options: {
      readonly gate?: UnifiedActionGate;
      readonly transport?: GoogleCalendarWriteTransport;
      readonly env?: Env;
    } = {}
  ) {
    this.gate = options.gate ?? getUnifiedActionGate();
    this.transport = options.transport ?? defaultGoogleTransport();
    this.env = options.env;
  }

  proposeCreateEvent(input: GoogleCalendarEventInput): ActionProposalResult {
    return this.gate.propose({
      actionId: input.actionId,
      userId: input.userId,
      kind: 'calendar_event',
      channel: 'calendar',
      payload: buildPayload(input),
      safety: input.safety,
      idempotencyKey: input.idempotencyKey,
      requireConfirmation: true,
    });
  }

  async createEvent(
    input: GoogleCalendarEventInput,
    token?: ConfirmationToken
  ): Promise<ProviderWriteResult<{ readonly externalId: string }>> {
    const start = new Date(input.startIso);
    const end = new Date(input.endIso);
    const event = toUnifiedEvent(input);
    const result = await executeGatedProviderWrite<{ readonly externalId: string }>({
      adapter: 'google-calendar',
      operation: 'create_event',
      requiredFlags: ['CALENDAR_WRITE_TO_PROVIDER'],
      env: this.env,
      gate: this.gate,
      proposal: {
        actionId: input.actionId,
        userId: input.userId,
        kind: 'calendar_event',
        channel: 'calendar',
        payload: buildPayload(input),
        safety: input.safety,
        idempotencyKey: input.idempotencyKey,
        requireConfirmation: true,
      },
      token,
      execute: async () => {
        const created = await this.transport.createEvent(input.userId, event);
        if (!created.ok || !created.externalId) {
          return { ok: false, errorCode: 'GOOGLE_CREATE_FAILED' };
        }
        return { ok: true, value: { externalId: created.externalId } };
      },
      verifyPostCondition: async (value) => {
        if (!value?.externalId) return { stateMatches: false, detailCode: 'MISSING_EXTERNAL_ID' };
        const observed = await this.transport.findEventById(
          input.userId,
          value.externalId,
          new Date(start.getTime() - 60_000),
          new Date(end.getTime() + 60_000)
        );
        return {
          stateMatches: observed.exists,
          observedStateHash: observed.exists ? `gcal:${value.externalId}` : undefined,
        };
      },
      compensate: async (value) => {
        if (value?.externalId) {
          await this.transport.deleteEvent(input.userId, value.externalId);
        }
      },
    });
    log.info(
      {
        operation: 'create_event',
        ok: result.ok,
        reasonCode: result.reasonCode,
        externalId: result.value?.externalId,
      },
      'Google Calendar write completed'
    );
    return result;
  }

  async deleteEvent(
    input: {
      readonly userId: string;
      readonly externalId: string;
      readonly startIso: string;
      readonly endIso: string;
      readonly safety: ActionSafetyState;
      readonly actionId?: string;
      readonly idempotencyKey?: string;
    },
    token?: ConfirmationToken
  ): Promise<ProviderWriteResult<{ readonly deletedExternalId: string }>> {
    const start = new Date(input.startIso);
    const end = new Date(input.endIso);
    return executeGatedProviderWrite<{ readonly deletedExternalId: string }>({
      adapter: 'google-calendar',
      operation: 'delete_event',
      requiredFlags: ['CALENDAR_WRITE_TO_PROVIDER'],
      env: this.env,
      gate: this.gate,
      proposal: {
        actionId: input.actionId,
        userId: input.userId,
        kind: 'calendar_event',
        channel: 'calendar',
        payload: { provider: 'google', operation: 'delete', externalId: input.externalId },
        safety: input.safety,
        idempotencyKey: input.idempotencyKey,
        requireConfirmation: true,
      },
      token,
      execute: async () => {
        const deleted = await this.transport.deleteEvent(input.userId, input.externalId);
        return deleted
          ? { ok: true, value: { deletedExternalId: input.externalId } }
          : { ok: false, errorCode: 'GOOGLE_DELETE_FAILED' };
      },
      verifyPostCondition: async () => {
        const observed = await this.transport.findEventById(
          input.userId,
          input.externalId,
          new Date(start.getTime() - 60_000),
          new Date(end.getTime() + 60_000)
        );
        return {
          stateMatches: !observed.exists,
          observedStateHash: !observed.exists ? `gcal:deleted:${input.externalId}` : undefined,
        };
      },
    });
  }
}
