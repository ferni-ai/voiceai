import { performance } from 'node:perf_hooks';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FallbackLogger } from '../../../utils/safe-logger.js';
import {
  createProviderFailoverController,
  DEFAULT_FAILOVER_PROVIDERS,
  ProviderFailoverExhaustedError,
  type ProviderModality,
} from '../provider-failover.js';

function createSpyLogger(): { readonly logger: FallbackLogger; readonly calls: unknown[][] } {
  const calls: unknown[][] = [];
  const record = (...args: unknown[]): void => {
    calls.push(args);
  };
  const logger: FallbackLogger = {
    info: vi.fn(record),
    warn: vi.fn(record),
    error: vi.fn(record),
    debug: vi.fn(record),
    child: () => logger,
  };
  return { calls, logger };
}

function make503Error(detail = '503 Service Unavailable'): Error & { status: number } {
  const err = new Error(detail) as Error & { status: number };
  err.status = 503;
  return err;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('provider-failover', () => {
  it('configures 2 ZDR providers across STT, LLM (Vertex primary + secondary ZDR), and TTS', () => {
    const modalities: ProviderModality[] = ['stt', 'llm', 'tts'];
    for (const modality of modalities) {
      const pair = DEFAULT_FAILOVER_PROVIDERS[modality];
      expect(pair.primary.role).toBe('primary');
      expect(pair.secondary.role).toBe('secondary');
      expect(pair.primary.id).not.toBe(pair.secondary.id);
      expect(pair.primary.zeroDataRetention).toBe(true);
      expect(pair.secondary.zeroDataRetention).toBe(true);
    }
    expect(DEFAULT_FAILOVER_PROVIDERS.llm.primary.id).toContain('vertex');
    expect(DEFAULT_FAILOVER_PROVIDERS.llm.secondary.id).toContain('zdr');
  });

  it.each<ProviderModality>(['stt', 'llm', 'tts'])(
    'cuts over %s primary 503 failure to secondary in < 500ms (real latency)',
    async (modality) => {
      const spy = createSpyLogger();
      const controller = createProviderFailoverController({
        env: { MULTI_PROVIDER_FAILOVER: 'on' },
        failoverDeadlineMs: 120,
        failureThreshold: 2,
        logger: spy.logger,
      });

      const started = performance.now();
      const result = await controller.execute(modality, {
        primary: async () => Promise.reject(make503Error()),
        secondary: async () => Promise.resolve(`secondary-${modality}-ok`),
      });
      const elapsed = performance.now() - started;

      expect(result.value).toBe(`secondary-${modality}-ok`);
      expect(result.role).toBe('secondary');
      expect(result.providerId).toBe(DEFAULT_FAILOVER_PROVIDERS[modality].secondary.id);
      expect(result.failedOver).toBe(true);
      expect(result.failoverReason).toBe('http_503');
      expect(elapsed).toBeLessThan(500);
      expect(result.latencyMs).toBeLessThan(500);
    }
  );

  it('aborts slow primary stall and completes failover in < 500ms with deterministic timers and real clock', async () => {
    vi.useFakeTimers();
    let nowMs = 1_000;
    const fakeController = createProviderFailoverController({
      env: { MULTI_PROVIDER_FAILOVER: 'on' },
      now: () => nowMs,
      failoverDeadlineMs: 200,
      failureThreshold: 1,
    });

    let primaryAborted = false;
    const pending = fakeController.execute('llm', {
      primary: async (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            primaryAborted = true;
            reject(new Error('aborted'));
          });
        }),
      secondary: async () => {
        nowMs += 40;
        return Promise.resolve('zdr-fallback-response');
      },
    });

    nowMs += 200;
    await vi.advanceTimersByTimeAsync(200);
    const fakeResult = await pending;

    expect(primaryAborted).toBe(true);
    expect(fakeResult.value).toBe('zdr-fallback-response');
    expect(fakeResult.role).toBe('secondary');
    expect(fakeResult.failoverReason).toBe('deadline_exceeded');
    expect(fakeResult.latencyMs).toBe(240);
    expect(fakeResult.latencyMs).toBeLessThan(500);
    expect(fakeResult.circuitState).toBe('open');

    vi.useRealTimers();
    const realController = createProviderFailoverController({
      env: { MULTI_PROVIDER_FAILOVER: 'on' },
      failoverDeadlineMs: 80,
      failureThreshold: 1,
    });
    const started = performance.now();
    const realResult = await realController.execute('tts', {
      primary: async (signal) =>
        new Promise<string>((resolve) => {
          const timer = setTimeout(() => resolve('too-late'), 2_000);
          signal.addEventListener('abort', () => clearTimeout(timer));
        }),
      secondary: async () => Promise.resolve('sonata-fast-fallback'),
    });
    const realElapsed = performance.now() - started;

    expect(realResult.value).toBe('sonata-fast-fallback');
    expect(realResult.failoverReason).toBe('deadline_exceeded');
    expect(realElapsed).toBeLessThan(500);
  });

  it('opens circuit, routes fast-path secondary, probes half-open, and recovers to closed', async () => {
    let clockMs = 10_000;
    const spy = createSpyLogger();
    const controller = createProviderFailoverController({
      env: { MULTI_PROVIDER_FAILOVER: 'on' },
      now: () => clockMs,
      failureThreshold: 2,
      openCooldownMs: 5_000,
      halfOpenSuccessThreshold: 1,
      logger: spy.logger,
    });

    const primaryMock = vi
      .fn<(signal: AbortSignal) => Promise<string>>()
      .mockRejectedValueOnce(make503Error())
      .mockRejectedValueOnce(make503Error())
      .mockResolvedValue('primary-recovered');
    const secondaryMock = vi
      .fn<(signal: AbortSignal) => Promise<string>>()
      .mockResolvedValue('secondary-ok');

    const first = await controller.execute('llm', {
      primary: primaryMock,
      secondary: secondaryMock,
    });
    expect(first.circuitState).toBe('closed');

    const second = await controller.execute('llm', {
      primary: primaryMock,
      secondary: secondaryMock,
    });
    expect(second.circuitState).toBe('open');
    expect(primaryMock).toHaveBeenCalledTimes(2);

    // While circuit is open and cooldown hasn't elapsed, primary must NOT be called.
    clockMs += 1_000;
    const fastPath = await controller.execute('llm', {
      primary: primaryMock,
      secondary: secondaryMock,
    });
    expect(primaryMock).toHaveBeenCalledTimes(2);
    expect(fastPath.role).toBe('secondary');
    expect(fastPath.failoverReason).toBe('circuit_open');

    // After cooldown, failed synthetic probe keeps circuit open.
    clockMs += 5_000;
    const failedProbe = await controller.runHealthProbe('llm', async () => Promise.resolve(false));
    expect(failedProbe.healthy).toBe(false);
    expect(failedProbe.circuitState).toBe('open');

    // After next cooldown, healthy synthetic probe closes circuit and restores primary routing.
    clockMs += 5_000;
    const healthyProbe = await controller.runHealthProbe('llm', async () => Promise.resolve(true));
    expect(healthyProbe.healthy).toBe(true);
    expect(healthyProbe.circuitState).toBe('closed');
    expect(controller.getStatus('llm').consecutiveFailures).toBe(0);

    const recovered = await controller.execute('llm', {
      primary: primaryMock,
      secondary: secondaryMock,
    });
    expect(recovered.role).toBe('primary');
    expect(recovered.value).toBe('primary-recovered');
    expect(recovered.failedOver).toBe(false);
    expect(controller.getAllStatuses().llm.state).toBe('closed');
  });

  it('throws typed ProviderFailoverExhaustedError when both primary and secondary fail', async () => {
    const spy = createSpyLogger();
    const controller = createProviderFailoverController({
      env: { MULTI_PROVIDER_FAILOVER: 'on' },
      logger: spy.logger,
    });

    await expect(
      controller.execute('stt', {
        primary: async () => Promise.reject(make503Error()),
        secondary: async () => Promise.reject(new Error('secondary down')),
      })
    ).rejects.toBeInstanceOf(ProviderFailoverExhaustedError);

    try {
      await controller.execute('stt', {
        primary: async () => Promise.reject(make503Error()),
        secondary: async () => Promise.reject(new Error('secondary down')),
      });
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderFailoverExhaustedError);
      const exhausted = error as ProviderFailoverExhaustedError;
      expect(exhausted.modality).toBe('stt');
      expect(exhausted.primaryReason).toBe('http_503');
      expect(exhausted.secondaryReason).toBe('provider_error');
    }
  });

  it('maintains strict flag-off parity by routing directly to primary with zero overhead', async () => {
    const spy = createSpyLogger();
    const controller = createProviderFailoverController({
      env: { MULTI_PROVIDER_FAILOVER: 'off' },
      logger: spy.logger,
    });
    const secondary = vi.fn<(signal: AbortSignal) => Promise<string>>(async () =>
      Promise.resolve('unused-secondary')
    );

    expect(controller.isEnabled()).toBe(false);
    const ok = await controller.execute('llm', {
      primary: async () => Promise.resolve('direct-primary'),
      secondary,
    });
    expect(ok.value).toBe('direct-primary');
    expect(ok.role).toBe('primary');
    expect(ok.failoverActive).toBe(false);
    expect(secondary).not.toHaveBeenCalled();

    await expect(
      controller.execute('llm', {
        primary: async () => Promise.reject(make503Error()),
        secondary,
      })
    ).rejects.toThrow('503 Service Unavailable');
    expect(secondary).not.toHaveBeenCalled();
    expect(controller.getStatus('llm').totalFailovers).toBe(0);
    expect(spy.calls).toHaveLength(0);
  });

  it('emits structured failover logs with zero PII canary leaks even when errors echo caller text', async () => {
    const spy = createSpyLogger();
    const controller = createProviderFailoverController({
      env: { MULTI_PROVIDER_FAILOVER: 'on' },
      logger: spy.logger,
    });
    const piiName = 'CANARY_JORDAN_LEE_9921';
    const piiPhone = '+1-555-019-9921';

    await expect(
      controller.execute('llm', {
        primary: async () =>
          Promise.reject(make503Error(`503 failed while serving ${piiName} (${piiPhone})`)),
        secondary: async () =>
          Promise.reject(new Error(`secondary rejected payload for ${piiName} ${piiPhone}`)),
      })
    ).rejects.toBeInstanceOf(ProviderFailoverExhaustedError);

    expect(spy.calls.length).toBeGreaterThanOrEqual(2);
    const serialized = JSON.stringify(spy.calls);
    expect(serialized).not.toContain(piiName);
    expect(serialized).not.toContain(piiPhone);
  });
});
