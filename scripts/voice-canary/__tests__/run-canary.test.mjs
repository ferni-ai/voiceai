// Deterministic state-machine tests for run-canary.mjs using an injectable mock transport.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { EXIT_CODES, loadCanaryTargets, runVoiceCanary } from '../run-canary.mjs';
import { sha256Hex } from '../fixtures/generate-fixtures.mjs';

function makeVoiceFrame(amplitude = 9000, freqHz = 220, sampleRate = 24000) {
  const n = (sampleRate * 20) / 1000; // 480 samples (20 ms)
  const out = new Int16Array(n);
  for (let i = 0; i < n; i += 1) {
    out[i] = Math.max(
      -32768,
      Math.min(32767, Math.round(amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate)))
    );
  }
  return out;
}

function makeClippedFrame(sampleRate = 24000) {
  const frame = makeVoiceFrame(9000, 220, sampleRate);
  for (let i = 0; i < Math.floor(frame.length * 0.25); i += 1) {
    frame[i] = i % 2 === 0 ? 32767 : -32768;
  }
  return frame;
}

function createVirtualClockHarness(scenario = {}) {
  let nowMs = 0;
  const scheduled = [];
  const calls = { connectOpts: null, streamed: [], cleanedUp: false };
  let activeCalls = scenario.initialActiveCalls ?? 0;

  const scheduleAt = (atMs, fn) => {
    scheduled.push({ atMs, fn });
    scheduled.sort((a, b) => a.atMs - b.atMs);
  };

  const advanceTo = (targetMs) => {
    while (scheduled.length > 0 && scheduled[0].atMs <= targetMs) {
      const next = scheduled.shift();
      nowMs = Math.max(nowMs, next.atMs);
      next.fn();
    }
    nowMs = Math.max(nowMs, targetMs);
  };

  const clock = () => nowMs;
  const sleep = async (ms) => {
    advanceTo(nowMs + Math.max(1, ms));
  };

  const emitBurst = (onFrame, startAt, count, factory) => {
    for (let i = 0; i < count; i += 1) {
      scheduleAt(startAt + i * 20, () => {
        onFrame({ samples: factory(i), sampleRate: 24000, timestampMs: nowMs });
      });
    }
  };

  let onAudioFrame = null;
  let turn1ReplyCancelAfter = Infinity;

  const transport = {
    async getActiveCallsCount() {
      return activeCalls;
    },
    async connect(opts) {
      calls.connectOpts = opts;
      onAudioFrame = opts.onAgentAudioFrame;
      advanceTo(nowMs + (scenario.connectLatencyMs ?? 120));
      if (scenario.connectError) throw scenario.connectError;
      activeCalls += 1;

      if (scenario.dispatchLatencyMs !== null) {
        const joinAt = nowMs + (scenario.dispatchLatencyMs ?? 150);
        scheduleAt(joinAt, () => {
          opts.onAgentJoined({ agentIdentity: 'ferni-voice-agent', timestampMs: nowMs });
          if (scenario.greetingLatencyMs !== null) {
            const greetStart = joinAt + (scenario.greetingLatencyMs ?? 300);
            const greetFactory =
              scenario.greetingMode === 'silent'
                ? () => new Int16Array(480)
                : () => makeVoiceFrame();
            emitBurst(onAudioFrame, greetStart, scenario.greetingFrames ?? 20, greetFactory);
          }
        });
      }
    },
    async streamPcm(buf, meta) {
      const startedAtMs = nowMs;
      calls.streamed.push({ bytes: buf.byteLength, meta });
      const idx = calls.streamed.length;
      if (idx === 1) {
        advanceTo(nowMs + 1200);
        const endedAtMs = nowMs;
        if (scenario.turn1LatencyMs !== null) {
          const replyStart = endedAtMs + (scenario.turn1LatencyMs ?? 450);
          const turn1Factory =
            scenario.turn1Mode === 'silent'
              ? () => new Int16Array(480)
              : scenario.turn1Mode === 'clipped'
                ? () => makeClippedFrame()
                : () => makeVoiceFrame();
          for (let i = 0; i < (scenario.turn1Frames ?? 120); i += 1) {
            const t = replyStart + i * 20;
            scheduleAt(t, () => {
              if (nowMs <= turn1ReplyCancelAfter) {
                onAudioFrame({ samples: turn1Factory(i), sampleRate: 24000, timestampMs: nowMs });
              }
            });
          }
        }
        return { startedAtMs, endedAtMs, frameCount: 60 };
      }
      // Barge-in utterance
      const stopDelay = scenario.bargeInStopDelayMs;
      if (stopDelay === null) {
        turn1ReplyCancelAfter = Infinity;
      } else {
        turn1ReplyCancelAfter = startedAtMs + (stopDelay ?? 180);
      }
      advanceTo(nowMs + 100);
      return { startedAtMs, endedAtMs: nowMs, frameCount: 45 };
    },
    async disconnectAndCleanup() {
      calls.cleanedUp = true;
      advanceTo(nowMs + 50);
      if (scenario.teardownLeak) {
        return { disconnected: true, roomDeleted: false };
      }
      if (activeCalls > (scenario.initialActiveCalls ?? 0)) activeCalls -= 1;
      return { disconnected: true, roomDeleted: true };
    },
  };

  return { clock, sleep, transport, calls };
}

describe('runVoiceCanary state machine', () => {
  const targets = loadCanaryTargets();

  it('passes full happy path with synthetic identity, traceparent, clarity, barge-in, and teardown', async () => {
    const h = createVirtualClockHarness({
      connectLatencyMs: 200,
      dispatchLatencyMs: 250,
      greetingLatencyMs: 400,
      turn1LatencyMs: 650,
      bargeInStopDelayMs: 180,
    });
    const report = await runVoiceCanary({
      env: 'prod',
      targets,
      clock: h.clock,
      sleep: h.sleep,
      transport: h.transport,
    });

    expect(report.exitCode).toBe(EXIT_CODES.PASS);
    expect(report.passed).toBe(true);
    expect(report.failCodes).toEqual([]);
    expect(report.infraErrorCode).toBeNull();
    expect(report.env).toBe('prod');
    expect(report.identity).toBe('canary_probe_prod');
    expect(report.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(report.traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);

    expect(h.calls.connectOpts.identity).toBe('canary_probe_prod');
    expect(h.calls.connectOpts.metadata).toMatchObject({
      syntheticCanary: true,
      userKind: 'canary',
      traceId: report.traceId,
      traceparent: report.traceparent,
    });
    expect(h.calls.streamed).toHaveLength(2);
    expect(h.calls.streamed[0].meta).toEqual({ sampleRate: 48000, frameMs: 20 });
    expect(h.calls.cleanedUp).toBe(true);

    expect(report.stages.connectMs).toBeLessThanOrEqual(targets.connectTimeoutMs);
    expect(report.stages.agentDispatchMs).toBeLessThanOrEqual(targets.agentDispatchMs);
    expect(report.stages.greetingFirstAudioMs).toBeLessThanOrEqual(targets.greetingFirstAudioMs);
    expect(report.stages.turn1GlassToGlassMs).toBeLessThanOrEqual(targets.turn1GlassToGlassMs);
    expect(report.stages.bargeInStopMs).toBeLessThanOrEqual(targets.bargeInStopMs);
    expect(report.stages.teardownOk).toBe(true);
    expect(report.stages.teardownActiveCallsDelta).toBe(0);
    expect(report.totalDurationMs).toBeLessThan(targets.probeMaxDurationMs);
  });

  it('M1: fails exitCode=1 SILENT_OUTPUT when agent emits all-zero greeting or turn1 PCM', async () => {
    const h = createVirtualClockHarness({ turn1Mode: 'silent' });
    const report = await runVoiceCanary({
      env: 'dev',
      targets,
      clock: h.clock,
      sleep: h.sleep,
      transport: h.transport,
    });
    expect(report.exitCode).toBe(EXIT_CODES.SLO_FAIL);
    expect(report.passed).toBe(false);
    expect(report.failCodes).toContain('SILENT_OUTPUT');
    expect(h.calls.cleanedUp).toBe(true);
  });

  it('M2: fails exitCode=1 CLIPPING_EXCEEDED when turn1 agent audio is hard-clipped', async () => {
    const h = createVirtualClockHarness({ turn1Mode: 'clipped' });
    const report = await runVoiceCanary({
      env: 'dev',
      targets,
      clock: h.clock,
      sleep: h.sleep,
      transport: h.transport,
    });
    expect(report.exitCode).toBe(EXIT_CODES.SLO_FAIL);
    expect(report.failCodes).toContain('CLIPPING_EXCEEDED');
  });

  it('M3: fails exitCode=1 BARGE_IN_SLO_BREACH when barge-in stop exceeds 500ms', async () => {
    const h = createVirtualClockHarness({ bargeInStopDelayMs: 800, turn1Frames: 180 });
    const report = await runVoiceCanary({
      env: 'dev',
      targets,
      clock: h.clock,
      sleep: h.sleep,
      transport: h.transport,
    });
    expect(report.exitCode).toBe(EXIT_CODES.SLO_FAIL);
    expect(report.failCodes).toContain('BARGE_IN_SLO_BREACH');
    expect(report.stages.bargeInStopMs).toBeGreaterThan(500);
  });

  it('fails exitCode=1 BARGE_IN_NOT_STOPPED when agent ignores barge-in completely', async () => {
    const h = createVirtualClockHarness({ bargeInStopDelayMs: null, turn1Frames: 300 });
    const report = await runVoiceCanary({
      env: 'dev',
      targets,
      clock: h.clock,
      sleep: h.sleep,
      transport: h.transport,
    });
    expect(report.exitCode).toBe(EXIT_CODES.SLO_FAIL);
    expect(report.failCodes).toContain('BARGE_IN_NOT_STOPPED');
  });

  it('fails exitCode=1 on Turn 1 G2G latency breach and teardown active-call leak', async () => {
    const h = createVirtualClockHarness({ turn1LatencyMs: 2400, teardownLeak: true });
    const report = await runVoiceCanary({
      env: 'dev',
      targets,
      clock: h.clock,
      sleep: h.sleep,
      transport: h.transport,
    });
    expect(report.exitCode).toBe(EXIT_CODES.SLO_FAIL);
    expect(report.failCodes).toContain('TURN1_G2G_SLO_BREACH');
    expect(report.failCodes).toContain('TEARDOWN_LEAK');
    expect(report.stages.teardownActiveCallsDelta).toBe(1);
  });

  it('fails exitCode=1 on connect timeout, agent dispatch timeout, and greeting timeout', async () => {
    const connTimeoutErr = Object.assign(new Error('CONNECT_TIMEOUT'), { code: 'CONNECT_TIMEOUT' });
    const h1 = createVirtualClockHarness({ connectError: connTimeoutErr });
    const r1 = await runVoiceCanary({
      env: 'dev',
      targets,
      clock: h1.clock,
      sleep: h1.sleep,
      transport: h1.transport,
    });
    expect(r1.exitCode).toBe(EXIT_CODES.SLO_FAIL);
    expect(r1.failCodes).toContain('CONNECT_TIMEOUT');

    const h2 = createVirtualClockHarness({ dispatchLatencyMs: null });
    const r2 = await runVoiceCanary({
      env: 'dev',
      targets,
      clock: h2.clock,
      sleep: h2.sleep,
      transport: h2.transport,
    });
    expect(r2.exitCode).toBe(EXIT_CODES.SLO_FAIL);
    expect(r2.failCodes).toContain('AGENT_DISPATCH_TIMEOUT');

    const h3 = createVirtualClockHarness({ greetingLatencyMs: null });
    const r3 = await runVoiceCanary({
      env: 'dev',
      targets,
      clock: h3.clock,
      sleep: h3.sleep,
      transport: h3.transport,
    });
    expect(r3.exitCode).toBe(EXIT_CODES.SLO_FAIL);
    expect(r3.failCodes).toContain('GREETING_TIMEOUT');
  });

  it('returns exitCode=2 on infra/auth errors and still executes teardown cleanup', async () => {
    const authErr = Object.assign(new Error('401 unauthorized token for Sam Rivera'), {
      code: 'CONNECT_AUTH_ERROR',
    });
    const h = createVirtualClockHarness({ connectError: authErr });
    const report = await runVoiceCanary({
      env: 'dev',
      targets,
      clock: h.clock,
      sleep: h.sleep,
      transport: h.transport,
    });
    expect(report.exitCode).toBe(EXIT_CODES.INFRA_ERROR);
    expect(report.infraErrorCode).toBe('CONNECT_AUTH_ERROR');
    expect(h.calls.cleanedUp).toBe(true);

    const missing = await runVoiceCanary({ env: 'dev', targets, transport: null });
    expect(missing.exitCode).toBe(EXIT_CODES.INFRA_ERROR);
    expect(missing.infraErrorCode).toBe('MISSING_ENV');
  });

  it('returns exitCode=2 FIXTURE_INTEGRITY_ERROR when manifest checksum is corrupted', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'canary-bad-fixture-'));
    try {
      const turn1Buf = Buffer.alloc(100);
      const bargeBuf = Buffer.alloc(100);
      writeFileSync(join(dir, 'turn1-ping.pcm'), turn1Buf);
      writeFileSync(join(dir, 'barge-in-interrupt.pcm'), bargeBuf);
      writeFileSync(
        join(dir, 'manifest.json'),
        JSON.stringify({
          fixtures: [
            { file: 'turn1-ping.pcm', role: 'turn1', bytes: 100, sha256: 'deadbeef' },
            {
              file: 'barge-in-interrupt.pcm',
              role: 'barge_in',
              bytes: 100,
              sha256: sha256Hex(bargeBuf),
            },
          ],
        })
      );
      const h = createVirtualClockHarness();
      const report = await runVoiceCanary({
        env: 'dev',
        fixturesDir: dir,
        clock: h.clock,
        sleep: h.sleep,
        transport: h.transport,
      });
      expect(report.exitCode).toBe(EXIT_CODES.INFRA_ERROR);
      expect(report.infraErrorCode).toBe('FIXTURE_INTEGRITY_ERROR');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('M4: enforces strict zero-PII JSON output even when errors carry PII strings', async () => {
    const piiErr = new Error('User Sam Rivera 555-0199 sam@example.com transcript="hello world"');
    const h = createVirtualClockHarness({ connectError: piiErr });
    const report = await runVoiceCanary({
      env: 'dev',
      targets,
      clock: h.clock,
      sleep: h.sleep,
      transport: h.transport,
    });
    const serialized = JSON.stringify(report);
    for (const token of [
      'Sam Rivera',
      '555-0199',
      'sam@example.com',
      'hello world',
      'transcript',
    ]) {
      expect(serialized).not.toContain(token);
    }
    expect(Object.keys(report).sort()).toEqual([
      'clarity',
      'env',
      'exitCode',
      'failCodes',
      'identity',
      'infraErrorCode',
      'passed',
      'schemaVersion',
      'stages',
      'thresholds',
      'timestamp',
      'totalDurationMs',
      'traceId',
      'traceparent',
    ]);
  });
});
