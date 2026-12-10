/**
 * ActionGate- and Executable-Contract-verified Outlook OAuth write adapter.
 *
 * Respects OUTLOOK_CONNECT + CALENDAR_WRITE_TO_PROVIDER, routes every write
 * through UnifiedActionGate (T2 + SHA-256 payload hash), verifies world state
 * via verifyPostCondition(), and supports compensating rollback.
 *
 * @module services/integrations/outlook-adapter
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getUnifiedActionGate, type UnifiedActionGate } from '../actions/action-gate.js';
import type { ActionProposalResult } from '../actions/action-gate-types.js';
import type { ConfirmationToken } from '../actions/action-hash.js';
import type { ActionSafetyState } from '../actions/action-policy.js';
import { deleteOnProvider } from '../calendar/provider-writes.js';
import {
  OUTLOOK_SCOPES,
  outlookCreate,
  withOutlookEvents,
} from '../calendar/providers/outlook-state.js';
import type { CalendarEvent } from '../calendar/types.js';
import { executeGatedProviderWrite, type ProviderWriteResult } from './adapter-contract.js';

const log = createLogger({ module: 'integration-outlook-adapter' });

export interface OutlookEventInput {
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

export interface OutlookWriteTransport {
  readonly createEvent: (userId: string, event: CalendarEvent) => Promise<string | null>;
  readonly deleteEvent: (userId: string, externalId: string) => Promise<boolean>;
  readonly findEventById: (
    userId: string,
    externalId: string,
    windowStart: Date,
    windowEnd: Date
  ) => Promise<{ readonly exists: boolean }>;
}

function toOutlookCalendarEvent(input: OutlookEventInput): CalendarEvent {
  const now = new Date();
  return {
    id: input.eventId ?? `outlook_${now.getTime()}`,
    userId: input.userId,
    title: input.title,
    description: input.description,
    location: input.location,
    startTime: new Date(input.startIso),
    endTime: new Date(input.endIso),
    isAllDay: false,
    attendees: [],
    status: 'confirmed',
    source: 'outlook',
    externalId: input.eventId,
    syncStatus: 'pending',
    reminders: [],
    createdAt: now,
    updatedAt: now,
  };
}

function defaultOutlookTransport(): OutlookWriteTransport {
  return {
    createEvent: (userId, event) => outlookCreate(userId, event),
    deleteEvent: (userId, externalId) => deleteOnProvider(userId, 'outlook', externalId),
    findEventById: async (userId, externalId, windowStart, windowEnd) => {
      const events = await withOutlookEvents(userId, windowStart, windowEnd, []);
      return { exists: events.some((e) => e.externalId === externalId || e.id === externalId) };
    },
  };
}

function buildOutlookPayload(input: OutlookEventInput): Readonly<Record<string, unknown>> {
  return {
    provider: 'outlook',
    scopes: OUTLOOK_SCOPES,
    title: input.title,
    startIso: input.startIso,
    endIso: input.endIso,
    ...(input.location ? { location: input.location } : {}),
  };
}

export class OutlookWriteAdapter {
  private readonly gate: UnifiedActionGate;
  private readonly transport: OutlookWriteTransport;
  private readonly env?: Env;

  constructor(
    options: {
      readonly gate?: UnifiedActionGate;
      readonly transport?: OutlookWriteTransport;
      readonly env?: Env;
    } = {}
  ) {
    this.gate = options.gate ?? getUnifiedActionGate();
    this.transport = options.transport ?? defaultOutlookTransport();
    this.env = options.env;
  }

  proposeCreateEvent(input: OutlookEventInput): ActionProposalResult {
    return this.gate.propose({
      actionId: input.actionId,
      userId: input.userId,
      kind: 'calendar_event',
      channel: 'calendar',
      payload: buildOutlookPayload(input),
      safety: input.safety,
      idempotencyKey: input.idempotencyKey,
      requireConfirmation: true,
    });
  }

  async createEvent(
    input: OutlookEventInput,
    token?: ConfirmationToken
  ): Promise<ProviderWriteResult<{ readonly externalId: string }>> {
    const start = new Date(input.startIso);
    const end = new Date(input.endIso);
    const event = toOutlookCalendarEvent(input);
    const result = await executeGatedProviderWrite<{ readonly externalId: string }>({
      adapter: 'outlook-oauth',
      operation: 'create_event',
      requiredFlags: ['OUTLOOK_CONNECT', 'CALENDAR_WRITE_TO_PROVIDER'],
      env: this.env,
      gate: this.gate,
      proposal: {
        actionId: input.actionId,
        userId: input.userId,
        kind: 'calendar_event',
        channel: 'calendar',
        payload: buildOutlookPayload(input),
        safety: input.safety,
        idempotencyKey: input.idempotencyKey,
        requireConfirmation: true,
      },
      token,
      execute: async () => {
        const externalId = await this.transport.createEvent(input.userId, event);
        if (!externalId) {
          return { ok: false, errorCode: 'OUTLOOK_CREATE_FAILED' };
        }
        return { ok: true, value: { externalId } };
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
          observedStateHash: observed.exists ? `outlook:${value.externalId}` : undefined,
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
      'Outlook OAuth calendar write completed'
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
      adapter: 'outlook-oauth',
      operation: 'delete_event',
      requiredFlags: ['OUTLOOK_CONNECT', 'CALENDAR_WRITE_TO_PROVIDER'],
      env: this.env,
      gate: this.gate,
      proposal: {
        actionId: input.actionId,
        userId: input.userId,
        kind: 'calendar_event',
        channel: 'calendar',
        payload: { provider: 'outlook', operation: 'delete', externalId: input.externalId },
        safety: input.safety,
        idempotencyKey: input.idempotencyKey,
        requireConfirmation: true,
      },
      token,
      execute: async () => {
        const deleted = await this.transport.deleteEvent(input.userId, input.externalId);
        return deleted
          ? { ok: true, value: { deletedExternalId: input.externalId } }
          : { ok: false, errorCode: 'OUTLOOK_DELETE_FAILED' };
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
          observedStateHash: !observed.exists ? `outlook:deleted:${input.externalId}` : undefined,
        };
      },
    });
  }
}
