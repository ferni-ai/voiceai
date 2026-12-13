import { beforeEach, describe, expect, it, vi } from 'vitest';

const calendarMocks = vi.hoisted(() => ({
  createEvent: vi.fn(async () => ({
    id: 'evt-1',
    title: 'Focus Block',
    startTime: new Date('2026-12-13T15:00:00Z'),
    endTime: new Date('2026-12-13T16:00:00Z'),
  })),
  updateEvent: vi.fn(async () => ({
    id: 'evt-1',
    title: 'Updated Block',
    startTime: new Date('2026-12-13T15:00:00Z'),
    endTime: new Date('2026-12-13T16:00:00Z'),
  })),
  deleteEvent: vi.fn(async () => true),
}));

vi.mock('../calendar-service.js', () => calendarMocks);

import { UnifiedActionGate } from '../../actions/action-gate.js';
import {
  createGuardedCalendarEvent,
  deleteGuardedCalendarEvent,
  updateGuardedCalendarEvent,
} from '../guarded-calendar-gateway.js';

const sampleEvent = {
  title: 'Focus Block',
  startTime: new Date('2026-12-13T15:00:00Z'),
  endTime: new Date('2026-12-13T16:00:00Z'),
};

describe('guarded-calendar-gateway', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('delegates directly to calendar-service when UNIFIED_ACTION_GATE is off', async () => {
    const env = { UNIFIED_ACTION_GATE: 'off' };

    const created = await createGuardedCalendarEvent('user-1', sampleEvent, { env });
    expect(created?.id).toBe('evt-1');
    expect(calendarMocks.createEvent).toHaveBeenCalledTimes(1);

    const updated = await updateGuardedCalendarEvent(
      'user-1',
      'evt-1',
      { title: 'Updated Block' },
      { env }
    );
    expect(updated?.title).toBe('Updated Block');
    expect(calendarMocks.updateEvent).toHaveBeenCalledTimes(1);

    const deleted = await deleteGuardedCalendarEvent('user-1', 'evt-1', { env });
    expect(deleted).toBe(true);
    expect(calendarMocks.deleteEvent).toHaveBeenCalledTimes(1);
  });

  it('blocks unverified or crisis-held writes before calendar-service executes when flag is on', async () => {
    const env = { UNIFIED_ACTION_GATE: 'on' };
    const gate = new UnifiedActionGate();

    const unverified = await createGuardedCalendarEvent('user-1', sampleEvent, {
      env,
      gate,
      safety: { speakerVerified: false, actorKind: 'unverified' },
    });
    expect(unverified).toBeNull();
    expect(calendarMocks.createEvent).not.toHaveBeenCalled();

    const crisisHeld = await deleteGuardedCalendarEvent('user-1', 'evt-1', {
      env,
      gate,
      safety: { speakerVerified: true, actorKind: 'owner', activeCrisis: true },
    });
    expect(crisisHeld).toBe(false);
    expect(calendarMocks.deleteEvent).not.toHaveBeenCalled();
  });

  it('permits verified owner writes through UnifiedActionGate when flag is on', async () => {
    const env = { UNIFIED_ACTION_GATE: 'on' };
    const gate = new UnifiedActionGate();

    const created = await createGuardedCalendarEvent('user-1', sampleEvent, {
      env,
      gate,
      confirmed: true,
      safety: { speakerVerified: true, actorKind: 'owner' },
    });
    expect(created?.id).toBe('evt-1');
    expect(calendarMocks.createEvent).toHaveBeenCalledTimes(1);
  });
});
