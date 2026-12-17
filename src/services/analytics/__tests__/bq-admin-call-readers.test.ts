/**
 * Unit tests for BigQuery call_events & turn_metrics admin readers.
 */
import { describe, expect, it } from 'vitest';
import {
  readDashboardSummaryFromBq,
  readRecentHandoffEventsFromBq,
  readVoiceDashboardFromBq,
} from '../bq-admin-call-readers.js';
import { readHumanListeningFromBq, readSpeechMetricsFromBq } from '../bq-admin-speech-readers.js';

describe('bq-admin-call-readers', () => {
  it('returns null cleanly when no runner is injected in unit tests', async () => {
    expect(await readDashboardSummaryFromBq()).toBeNull();
    expect(await readRecentHandoffEventsFromBq()).toBeNull();
    expect(await readVoiceDashboardFromBq()).toBeNull();
    expect(await readSpeechMetricsFromBq()).toBeNull();
    expect(await readHumanListeningFromBq()).toBeNull();
  });

  it('reads dashboard summary and recent sessions from call_events', async () => {
    let call = 0;
    const res = await readDashboardSummaryFromBq(24, async () => {
      call++;
      return call === 1
        ? [['15', '620.4', '1']]
        : [['sess_hash_1', 'ferni', '2026-12-15T12:00:00Z', '180000', '12']];
    });
    expect(res).toEqual({
      totalSessions: 15,
      avgLatencyMs: 620,
      errorRate: 0.0667,
      recentSessions: [
        {
          id: 'sess_hash_1',
          persona: 'ferni',
          startTime: '2026-12-15T12:00:00Z',
          duration: 180,
          messageCount: 12,
        },
      ],
      source: 'bigquery',
    });
  });

  it('reads recent handoff events from call_events and returns null on empty/error', async () => {
    const res = await readRecentHandoffEventsFromBq(10, async () => [
      ['sess_h1', 'maya', '2', '240000', 'normal', '2026-12-15T11:00:00Z'],
    ]);
    expect(res).toMatchObject({
      totalHandoffs: 2,
      callsWithHandoffs: 1,
      source: 'bigquery',
    });
    expect(await readRecentHandoffEventsFromBq(10, async () => [])).toBeNull();
    expect(
      await readRecentHandoffEventsFromBq(10, async () => {
        throw new Error('BQ down');
      })
    ).toBeNull();
  });

  it('reads voice-dashboard latency & tool stats from call_events + turn_metrics', async () => {
    const res = await readVoiceDashboardFromBq(24, async () => [
      [
        '20',
        '160',
        '710',
        '650',
        '1290',
        '540',
        '695',
        '16',
        '180',
        '290',
        '140',
        '42',
        '30',
        '9',
        '3',
        '0.92',
      ],
    ]);
    expect(res).toMatchObject({
      totalCalls: 20,
      totalTurns: 160,
      avgTurnMs: 695,
      p50TurnMs: 650,
      p90TurnMs: 1290,
      slowTurnPercentage: 10,
      toolCallsTotal: 42,
      turnsWithTools: 30,
      source: 'bigquery',
    });
  });

  it('reads speech metrics & per-persona breakdown from call_events', async () => {
    let call = 0;
    const res = await readSpeechMetricsFromBq(24, async () => {
      call++;
      return call === 1
        ? [['10', '80', '185.5', '420', '640', '610', '1120', '4', '0.89']]
        : [['ferni', '7', '56', '620', '190', '3', '0.91']];
    });
    expect(res).toMatchObject({
      totalSessions: 10,
      totalTurns: 80,
      avgResponseLatencyMs: 640,
      interruptionRate: 0.05,
      source: 'bigquery',
    });
    expect(res?.personas).toHaveLength(1);
    expect(res?.personas[0].personaId).toBe('ferni');
  });

  it('reads human-listening interruption & barge-in signals from call_events + turn_metrics', async () => {
    let call = 0;
    const res = await readHumanListeningFromBq(24, async () => {
      call++;
      return call === 1
        ? [['8', '64', '6', '5', '9', '380', '275', '0.9']]
        : [['sess_h9', '2026-12-15T10:00:00Z', 'ferni', '3', '10']];
    });
    expect(res).toMatchObject({
      totalSessions: 8,
      interruptionCount: 6,
      bargeInTurns: 5,
      pauseHoldTurns: 9,
      avgPauseHoldMs: 380,
      source: 'bigquery',
    });
    expect(res?.signals[0]).toMatchObject({
      sessionId: 'sess_h9',
      signalType: 'interruption',
      severity: 'medium',
    });
  });
});
