/**
 * HEALTH_ALERT_STREAK: one stalled provider probe no longer raises "Critical Services
 * Down"; three failed checks in a row do. The count is health-monitors.ts's own counter,
 * kept per service and per caller, so these rows run the real health monitors with only
 * the network probes stubbed, and the real orchestrator on fake timers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HealthMonitor } from '../../self-healing/health-monitors.js';

const health = vi.hoisted(() => ({ down: new Set<string>() }));

vi.mock('../provider-status.js', () => ({
  healthServices: () => ['cartesia', 'gemini'],
  checkProviderStatuses: async () => [],
  describeProviderIssue: () => '',
  criticalDown: () => false,
}));
vi.mock('../../observability/resilience-metrics.js', () => ({
  resilienceMetrics: { recordHealthCheck: vi.fn() },
}));
vi.mock('../../self-healing/anomaly-detection.js', () => ({
  recordLatency: vi.fn(),
  recordSuccessRate: vi.fn(),
}));

const CRITICAL = 'critical:Critical Services Down';
const DEGRADED = 'warning:Services Degraded';
const env = { ...process.env };

/** The real health monitors, each network probe replaced by one that reads `health.down`. */
async function realMonitors() {
  const hm = await import('../../self-healing/health-monitors.js');
  for (const m of hm.getMonitors() as HealthMonitor[]) {
    m.check = async () =>
      health.down.has(m.name)
        ? { healthy: false, latencyMs: 5001, error: 'This operation was aborted' }
        : { healthy: true, latencyMs: 40 };
  }
  return hm;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  process.env.NODE_ENV = 'production';
  health.down = new Set(['cartesia']);
});
afterEach(async () => {
  const { stopOpsOrchestrator } = await import('../ops-orchestrator.js');
  stopOpsOrchestrator();
  (await import('../../self-healing/health-monitors.js')).stopHealthMonitoring();
  vi.useRealTimers();
  process.env = { ...env };
});

describe('servicesToAlert reads the health monitors counter', () => {
  it('on: alerts only at three failures in a row, as the orchestrator source saw them', async () => {
    const { servicesToAlert, healthSource } = await import('../health-alert-streak.js');
    const hm = await realMonitors();
    const ON = { HEALTH_ALERT_STREAK: 'on' };
    const source = healthSource(ON);
    expect(source).toBeDefined();
    const check = async () => {
      await hm.checkServiceHealth('cartesia', source);
      return servicesToAlert(['cartesia'], hm, ON);
    };
    expect(await check()).toEqual([]);
    expect(await check()).toEqual([]);
    expect(await check()).toEqual(['cartesia']);
    expect(await check()).toEqual(['cartesia']); // still down: still reported, so the resend keeps going
  });

  it('on: a probe that throws (or an open health circuit) counts as a failure in a row', async () => {
    const { servicesToAlert, healthSource } = await import('../health-alert-streak.js');
    const hm = await realMonitors();
    const cartesia = hm.getMonitors().find((m) => m.name === 'cartesia') as HealthMonitor;
    cartesia.check = async () => {
      throw new Error('socket hang up');
    };
    const ON = { HEALTH_ALERT_STREAK: 'on' };
    const source = healthSource(ON);
    await hm.checkServiceHealth('cartesia', source);
    await hm.checkServiceHealth('cartesia', source);
    await hm.checkServiceHealth('cartesia', source);
    expect(hm.getConsecutiveFailures('cartesia', source)).toBe(3);
    expect(servicesToAlert(['cartesia'], hm, ON)).toEqual(['cartesia']);
  });

  it('on: a pass in between starts the count again', async () => {
    const { healthSource } = await import('../health-alert-streak.js');
    const hm = await realMonitors();
    const source = healthSource({ HEALTH_ALERT_STREAK: 'on' });
    await hm.checkServiceHealth('cartesia', source);
    await hm.checkServiceHealth('cartesia', source);
    health.down.clear();
    await hm.checkServiceHealth('cartesia', source);
    expect(hm.getConsecutiveFailures('cartesia', source)).toBe(0);
  });

  it('off: every unhealthy service at once, and the shared count as before', async () => {
    const { servicesToAlert, healthSource } = await import('../health-alert-streak.js');
    const hm = await realMonitors();
    expect(healthSource({})).toBeUndefined();
    await hm.checkServiceHealth('cartesia', healthSource({}));
    expect(hm.getConsecutiveFailures('cartesia')).toBe(1);
    expect(
      servicesToAlert(['cartesia'], { getConsecutiveFailures: () => 0, ALERT_THRESHOLD: 3 }, {})
    ).toEqual(['cartesia']);
  });
});

describe('the ops orchestrator health alert', () => {
  /** Starts the orchestrator; resolves after the initial check plus `more` one-minute checks. */
  async function checks(more: number) {
    await realMonitors();
    const ops = await import('../ops-orchestrator.js');
    ops.startOpsOrchestrator({ enableSlack: false, serviceHealthIntervalMs: 60_000 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60_000 * more);
    return ops;
  }

  it('off: one failed cartesia probe raises the critical alert, as before', async () => {
    process.env.HEALTH_ALERT_STREAK = 'off';
    const status = (await checks(0)).getOpsStatus();
    expect(status.metrics.servicesDown).toContain('cartesia');
    expect(status.alerts.has(CRITICAL)).toBe(true);
  });

  it('on: two failed probes in a row raise nothing', async () => {
    process.env.HEALTH_ALERT_STREAK = 'on';
    const status = (await checks(1)).getOpsStatus();
    expect(status.metrics.servicesDown).toContain('cartesia');
    expect(status.alerts.has(CRITICAL)).toBe(false);
  });

  it('on: the third failed probe in a row raises the critical alert', async () => {
    process.env.HEALTH_ALERT_STREAK = 'on';
    const status = (await checks(2)).getOpsStatus();
    expect(status.alerts.has(CRITICAL)).toBe(true);
  });

  it('on: the monitor polls failing for minutes do not move the orchestrator streak', async () => {
    process.env.HEALTH_ALERT_STREAK = 'on';
    const hm = await realMonitors();
    hm.startHealthMonitoring(30_000, 15_000);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(hm.getConsecutiveFailures('cartesia')).toBeGreaterThanOrEqual(3);
    const ops = await checks(0);
    expect(ops.getOpsStatus().metrics.servicesDown).toContain('cartesia');
    expect(ops.getOpsStatus().alerts.has(CRITICAL)).toBe(false);
  });

  it('on: a critical provider down once beside a non-critical one down three times is a warning, not critical', async () => {
    process.env.HEALTH_ALERT_STREAK = 'on';
    health.down = new Set(['firestore']);
    const ops = await checks(1);
    health.down.add('cartesia');
    await vi.advanceTimersByTimeAsync(60_000);
    const status = ops.getOpsStatus();
    expect(status.metrics.servicesDown).toEqual(expect.arrayContaining(['cartesia', 'firestore']));
    expect(status.alerts.has(DEGRADED)).toBe(true);
    expect(status.alerts.has(CRITICAL)).toBe(false);
  });
});
