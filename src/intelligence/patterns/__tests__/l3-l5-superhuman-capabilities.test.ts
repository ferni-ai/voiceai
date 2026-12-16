import { describe, expect, it } from 'vitest';
import { adaptSensorSourceRecord } from '../../../memory/ontology/ports/index.js';
import { evaluateCrossDomainOverload } from '../overload-arbiter.js';
import { buildAnticipatoryMeetingDossier } from '../../../services/workflows/anticipatory-meeting-dossier.js';
import { undoUserLastAction } from '../../../execution/index.js';

describe('L3-L5 Superhuman Capabilities & External Ontology Ports', () => {
  it('adapts all 5 newly added external provider ports when ONTOLOGY_COMPOUNDING_WIRES=on', () => {
    const env = { ONTOLOGY_COMPOUNDING_WIRES: 'on' };
    const ts = '2026-12-15T18:00:00.000Z';
    expect(
      adaptSensorSourceRecord(
        {
          kind: 'google_calendar_snapshot',
          userId: 'u1',
          observedAtIso: ts,
          meetingCountToday: 7,
          totalMeetingMinutesToday: 360,
          backToBackBlocks: 3,
        },
        env
      ).ok
    ).toBe(true);
    expect(
      adaptSensorSourceRecord(
        {
          kind: 'gmail_thread_summary',
          userId: 'u1',
          observedAtIso: ts,
          awaitingReplyCount: 4,
          overdueThreadCount: 2,
        },
        env
      ).ok
    ).toBe(true);
    expect(
      adaptSensorSourceRecord(
        {
          kind: 'plaid_account_snapshot',
          userId: 'u1',
          observedAtIso: ts,
          linkedAccountCount: 3,
          monthlyRecurringCount: 12,
          spendingAnomalyDetected: true,
        },
        env
      ).ok
    ).toBe(true);
    expect(
      adaptSensorSourceRecord(
        {
          kind: 'whoop_recovery_snapshot',
          userId: 'u1',
          observedAtIso: ts,
          recoveryScorePct: 38,
          sleepHours: 5.1,
          hrvMs: 44,
        },
        env
      ).ok
    ).toBe(true);
    const spot = adaptSensorSourceRecord(
      {
        kind: 'spotify_listening_snapshot',
        userId: 'u1',
        observedAtIso: ts,
        topGenre: 'ambient',
        valenceScore: 0.42,
      },
      env
    );
    expect(spot.ok).toBe(true);
  });

  it('scores cross-domain overload across sleep, calendar density, capacity, and commitments', () => {
    expect(
      evaluateCrossDomainOverload({
        userId: 'u1',
        capacityScore: 8,
        sleepHours: 7.8,
        meetingsToday: 2,
        overdueCommitments: 0,
      }).severity
    ).toBe('low');

    const critical = evaluateCrossDomainOverload({
      userId: 'u1',
      capacityScore: 2,
      sleepHours: 4.8,
      meetingsToday: 7,
      meetingMinutesToday: 360,
      overdueCommitments: 3,
    });
    expect(critical.severity).toBe('critical');
    expect(critical.recommendedAction).toContain('45-minute recovery buffer');
  });

  it('builds an anticipatory meeting dossier and handles L4 undo gracefully', async () => {
    const dossier = await buildAnticipatoryMeetingDossier('u1', {
      id: 'evt_1',
      title: 'Q3 Roadmap with Sarah',
      startTime: new Date('2026-12-16T15:00:00Z'),
      endTime: new Date('2026-12-16T15:30:00Z'),
      attendees: ['sarah@example.com'],
      provider: 'google',
    } as never);
    expect(dossier.eventId).toBe('evt_1');

    const undo = await undoUserLastAction('u1');
    expect(undo.ok).toBe(false);
  });
});
