/**
 * HEALTH_ALERT_STREAK: one stalled provider probe no longer raises "Critical Services
 * Down"; three failed checks in a row do. The pure counter, then the real orchestrator
 * with its health monitors stubbed and fake timers driving the one-minute check.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { servicesToAlert } from '../health-alert-streak.js';

const ON = { HEALTH_ALERT_STREAK: 'on' };

describe('servicesToAlert', () => {
  it('on: reports a service only on its third failed check in a row', () => {
    const streaks = new Map<string, number>();
    const run = (down: string[]) => servicesToAlert(['cartesia', 'gemini'], down, ON, streaks);
    expect(run(['cartesia'])).toEqual([]);
    expect(run(['cartesia'])).toEqual([]);
    expect(run(['cartesia'])).toEqual(['cartesia']);
    expect(run(['cartesia'])).toEqual(['cartesia']);
  });

  it('on: a pass in between starts the count again', () => {
    const streaks = new Map<string, number>();
    const run = (down: string[]) => servicesToAlert(['cartesia'], down, ON, streaks);
    run(['cartesia']);
    run(['cartesia']);
    run([]);
    expect(run(['cartesia'])).toEqual([]);
    expect(streaks.get('cartesia')).toBe(1);
  });

  it('on: counts each service on its own', () => {
    const streaks = new Map<string, number>();
    const run = (down: string[]) => servicesToAlert(['cartesia', 'gemini'], down, ON, streaks);
    run(['cartesia']);
    run(['cartesia', 'gemini']);
    expect(run(['cartesia', 'gemini'])).toEqual(['cartesia']);
  });

  it('off: every unhealthy service, at once, while still counting', () => {
    const streaks = new Map<string, number>();
    expect(servicesToAlert(['cartesia'], ['cartesia'], {}, streaks)).toEqual(['cartesia']);
    expect(streaks.get('cartesia')).toBe(1);
  });
});

const health = vi.hoisted(() => ({ cartesiaUp: false }));

vi.mock('../../self-healing/health-monitors.js', () => ({
  checkServiceHealth: async (service: string) =>
    service === 'cartesia' && !health.cartesiaUp
      ? { healthy: false, latencyMs: 5001, error: 'This operation was aborted' }
      : { healthy: true, latencyMs: 40 },
}));
vi.mock('../provider-status.js', () => ({
  healthServices: () => ['cartesia', 'gemini'],
  checkProviderStatuses: async () => [],
  describeProviderIssue: () => '',
}));

describe('the ops orchestrator health alert', () => {
  const env = { ...process.env };
  const ALERT = 'critical:Critical Services Down';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    process.env.NODE_ENV = 'production';
    health.cartesiaUp = false;
  });
  afterEach(async () => {
    const { stopOpsOrchestrator } = await import('../ops-orchestrator.js');
    stopOpsOrchestrator();
    vi.useRealTimers();
    process.env = { ...env };
  });

  /** Starts the orchestrator; resolves after the initial check plus `more` interval checks. */
  async function checks(more: number) {
    const ops = await import('../ops-orchestrator.js');
    ops.startOpsOrchestrator({ enableSlack: false, serviceHealthIntervalMs: 60_000 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60_000 * more);
    return ops.getOpsStatus();
  }

  it('off: one failed cartesia probe raises the critical alert, as before', async () => {
    process.env.HEALTH_ALERT_STREAK = 'off';
    const status = await checks(0);
    expect(status.metrics.servicesDown).toContain('cartesia');
    expect(status.alerts.has(ALERT)).toBe(true);
  });

  it('on: two failed probes in a row raise nothing', async () => {
    process.env.HEALTH_ALERT_STREAK = 'on';
    const status = await checks(1);
    expect(status.metrics.servicesDown).toContain('cartesia');
    expect(status.alerts.has(ALERT)).toBe(false);
  });

  it('on: the third failed probe in a row raises the critical alert', async () => {
    process.env.HEALTH_ALERT_STREAK = 'on';
    const status = await checks(2);
    expect(status.alerts.has(ALERT)).toBe(true);
  });
});
