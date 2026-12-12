/**
 * Wire 5 — EventKit ephemeral call-only calendar Source-Record Port contract.
 *
 * Calendar items stay ephemeral to the active call; fails closed if marked
 * persistent (`ephemeralCallOnly !== true`).
 *
 * @module memory/ontology/ports/calendar
 */

import { createLogger } from '../../../utils/safe-logger.js';
import type { SensorPortOutcome } from './types.js';

const log = createLogger({ module: 'CalendarSourcePort' });

const MAX_EVENTS_PER_SNAPSHOT = 24;

interface EventKitCalendarSlot {
  eventHash: string;
  startIso: string;
  endIso: string;
  busyState: 'busy' | 'free' | 'tentative';
  category?: 'work' | 'personal' | 'health' | 'travel';
}

export interface EventKitSnapshotInput {
  kind: 'eventkit_call_snapshot';
  userId: string;
  observedAtIso: string;
  ephemeralCallOnly: boolean;
  slots: readonly EventKitCalendarSlot[];
}

export interface EventKitSnapshotRecord {
  slotCount: number;
  slots: readonly EventKitCalendarSlot[];
}

export function adaptEventKitSnapshot(
  input: EventKitSnapshotInput
): SensorPortOutcome<'eventkit_call_snapshot', EventKitSnapshotRecord> {
  if (input.ephemeralCallOnly !== true) {
    log.warn(
      { event: 'SENSOR_PORT_REJECTED', kind: input.kind, reason: 'must_be_ephemeral' },
      'EventKit adapter rejected non-ephemeral snapshot'
    );
    return { ok: false, reason: 'must_be_ephemeral' };
  }

  const slots = input.slots.slice(0, MAX_EVENTS_PER_SNAPSHOT);
  log.info(
    { event: 'SENSOR_PORT_ADAPTED', kind: input.kind, slotCount: slots.length },
    'EventKit ephemeral snapshot adapted'
  );

  return {
    ok: true,
    record: {
      kind: 'eventkit_call_snapshot',
      userId: input.userId,
      observedAtIso: input.observedAtIso,
      ephemeral: true,
      payload: { slotCount: slots.length, slots },
    },
  };
}
