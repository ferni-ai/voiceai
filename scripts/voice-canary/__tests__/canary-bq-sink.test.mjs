// Unit + adversarial mutation tests for canary-bq-sink.mjs, canary-escalation.mjs,
// and .github/workflows/synthetic-voice-canary.yml (Wave S3 / PR S3.2).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';
import { parse as parseYaml } from 'yaml';

import {
  ALLOWED_FAIL_REASONS,
  OTHER,
  buildCanaryBqRow,
  buildCanaryTimeSeries,
  evaluateCanaryEscalation,
  formatOpsAlertPayload,
  formatSlackPayload,
  isCanaryMetricsExportEnabled,
  processCanaryProbeReport,
} from '../canary-bq-sink.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../..');
const VALID_TRACE = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const VALID_SHA = '2c12ea6f6886922e41ad5aa0937210b8d3509d9f';

function makePassingReport(overrides = {}) {
  return {
    schemaVersion: 1,
    traceId: VALID_TRACE,
    traceparent: `00-${VALID_TRACE}-1122334455667788-01`,
    env: 'prod',
    identity: 'canary_probe_prod',
    timestamp: '2026-12-10T18:00:00.000Z',
    passed: true,
    exitCode: 0,
    failCodes: [],
    infraErrorCode: null,
    totalDurationMs: 12450,
    stages: {
      connectMs: 185,
      agentDispatchMs: 240,
      greetingFirstAudioMs: 410,
      turn1GlassToGlassMs: 680,
      bargeInStopMs: 175,
      teardownMs: 42,
      teardownOk: true,
      teardownActiveCallsDelta: 0,
    },
    clarity: {
      greeting: { rmsDbfs: -19.2, clippingRatio: 0 },
      turn1: { rmsDbfs: -18.55, clippingRatio: 0.0002 },
    },
    ...overrides,
  };
}

describe('buildCanaryBqRow & schema parity', () => {
  it('matches ferni_events/canary_probe_runs.json columns exactly with zero user_hash', () => {
    const schemaPath = join(
      ROOT,
      'src/services/analytics/__tests__/fixtures/ferni_events/canary_probe_runs.json'
    );
    const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
    const row = buildCanaryBqRow(makePassingReport(), { agentVersion: VALID_SHA });

    expect(Object.keys(row)).toEqual(schema.map((col) => col.name));
    expect(row).not.toHaveProperty('user_hash');
    expect(row).not.toHaveProperty('identity');
    expect(row).toEqual({
      event_ts: '2026-12-10T18:00:00.000Z',
      env: 'prod',
      trace_id: VALID_TRACE,
      agent_version: '2c12ea6f6886',
      passed: true,
      fail_reason: 'none',
      connect_ms: 185,
      dispatch_ms: 240,
      greeting_ms: 410,
      turn1_g2g_ms: 680,
      barge_in_stop_ms: 175,
      rms_dbfs: -18.55,
      clipping_ratio: 0.0002,
      teardown_ok: true,
    });
  });

  it('M3: collapses un-allowlisted fail_reason, env, trace_id, and PII strings to other', () => {
    const pii = 'Sam Rivera 555-0199 sam@example.com';
    const report = makePassingReport({
      env: `prod-${pii}`,
      traceId: pii,
      passed: false,
      failCodes: [`free text failure for ${pii}`],
      infraErrorCode: null,
    });
    const row = buildCanaryBqRow(report, { agentVersion: '5551234567' });

    expect(row.env).toBe(OTHER);
    expect(row.trace_id).toBe(OTHER);
    expect(row.agent_version).toBe(OTHER);
    expect(row.fail_reason).toBe(OTHER);
    expect(row.passed).toBe(false);

    const serialized = JSON.stringify(row);
    for (const token of ['Sam Rivera', '555-0199', 'sam@example.com', '5551234567']) {
      expect(serialized).not.toContain(token);
    }
  });

  it('keeps ALLOWED_FAIL_REASONS aligned with bq-fields.ts fail_reason allowlist', () => {
    const bqFieldsSrc = readFileSync(join(ROOT, 'src/services/analytics/bq-fields.ts'), 'utf8');
    for (const code of ALLOWED_FAIL_REASONS) {
      expect(bqFieldsSrc, `missing ${code} in bq-fields.ts`).toContain(`'${code}'`);
    }
  });
});

describe('1-strike vs 2-strike escalation & teardown integrity', () => {
  it('M1a: does not escalate on single non-hard failure; escalates on 2 consecutive failures', () => {
    const failRow = buildCanaryBqRow(
      makePassingReport({ env: 'dev', passed: false, failCodes: ['TURN1_G2G_SLO_BREACH'] }),
      { agentVersion: VALID_SHA }
    );
    const single = evaluateCanaryEscalation(failRow, [{ trace_id: '11'.repeat(16), passed: true }]);
    expect(single).toEqual({
      shouldEscalate: false,
      strikeCount: 1,
      escalationReason: 'none',
      teardownLeakDetected: false,
    });

    const double = evaluateCanaryEscalation(failRow, [
      { trace_id: '22'.repeat(16), passed: false },
    ]);
    expect(double).toEqual({
      shouldEscalate: true,
      strikeCount: 2,
      escalationReason: 'consecutive_failures',
      teardownLeakDetected: false,
    });

    // Deduplicates if current trace_id is already in recentRuns (prevents false 2-strike)
    const deduped = evaluateCanaryEscalation(failRow, [{ trace_id: VALID_TRACE, passed: false }]);
    expect(deduped.shouldEscalate).toBe(false);
    expect(deduped.strikeCount).toBe(1);
  });

  it('M1b: escalates immediately on 1 hard prod CONNECT_FAILED or SILENT_OUTPUT failure', () => {
    for (const hardReason of ['CONNECT_FAILED', 'SILENT_OUTPUT']) {
      const prodFail = buildCanaryBqRow(
        makePassingReport({
          env: 'prod',
          passed: false,
          failCodes: ['TURN1_G2G_SLO_BREACH', hardReason],
        }),
        { agentVersion: VALID_SHA }
      );
      expect(prodFail.fail_reason).toBe(hardReason);
      const result = evaluateCanaryEscalation(prodFail, [
        { trace_id: '33'.repeat(16), passed: true },
      ]);
      expect(result).toEqual({
        shouldEscalate: true,
        strikeCount: 1,
        escalationReason: 'prod_hard_failure',
        teardownLeakDetected: false,
      });

      // Same hard code on dev still waits for 2 consecutive strikes
      const devFail = buildCanaryBqRow(
        makePassingReport({ env: 'dev', passed: false, failCodes: [hardReason] }),
        { agentVersion: VALID_SHA }
      );
      const devResult = evaluateCanaryEscalation(devFail, [
        { trace_id: '44'.repeat(16), passed: true },
      ]);
      expect(devResult.shouldEscalate).toBe(false);
      expect(devResult.strikeCount).toBe(1);
    }
  });

  it('M2: detects teardown leak even if report claims passed=true and forces TEARDOWN_LEAK', () => {
    const leaked = makePassingReport({
      passed: true,
      stages: {
        connectMs: 150,
        agentDispatchMs: 200,
        greetingFirstAudioMs: 300,
        turn1GlassToGlassMs: 500,
        bargeInStopMs: 120,
        teardownOk: false,
        teardownActiveCallsDelta: 1,
      },
    });
    const row = buildCanaryBqRow(leaked, { agentVersion: VALID_SHA });
    expect(row.passed).toBe(false);
    expect(row.teardown_ok).toBe(false);
    expect(row.fail_reason).toBe('TEARDOWN_LEAK');

    const esc = evaluateCanaryEscalation(row, [{ trace_id: '55'.repeat(16), passed: true }]);
    expect(esc.teardownLeakDetected).toBe(true);
    expect(esc.strikeCount).toBe(1);
  });
});

describe('processCanaryProbeReport orchestration & flag-off parity', () => {
  it('flag-off parity: exports 0 Cloud Monitoring metrics when CANARY_METRICS_EXPORT is off', async () => {
    const insertAll = vi.fn(async () => ({}));
    const queryRecentRuns = vi.fn(async () => []);
    const writeTimeSeries = vi.fn(async () => undefined);
    const postSlack = vi.fn(async () => undefined);
    const logError = vi.fn();

    expect(isCanaryMetricsExportEnabled({})).toBe(false);
    expect(isCanaryMetricsExportEnabled({ CANARY_METRICS_EXPORT: 'off' })).toBe(false);

    const res = await processCanaryProbeReport(makePassingReport(), {
      agentVersion: VALID_SHA,
      insertAll,
      queryRecentRuns,
      writeTimeSeries,
      postSlack,
      logError,
      slackWebhookUrl: 'https://hooks.slack.test/services/T/B/X',
      envVars: { CANARY_METRICS_EXPORT: 'off' },
    });

    expect(res.bqInserted).toBe(true);
    expect(res.metricsExported).toBe(false);
    expect(res.metricsCount).toBe(0);
    expect(res.escalation.shouldEscalate).toBe(false);
    expect(res.slackSent).toBe(false);
    expect(writeTimeSeries).not.toHaveBeenCalled();
    expect(postSlack).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it('exports Cloud Monitoring gauges when CANARY_METRICS_EXPORT=on and escalates with zero-PII opsAlert', async () => {
    const insertAll = vi.fn(async () => ({}));
    const queryRecentRuns = vi.fn(async () => [{ trace_id: '66'.repeat(16), passed: true }]);
    const writeTimeSeries = vi.fn(async () => undefined);
    const postSlack = vi.fn(async () => undefined);
    const logError = vi.fn();

    const failReport = makePassingReport({
      env: 'prod',
      passed: false,
      failCodes: ['SILENT_OUTPUT'],
      stages: {
        connectMs: 210,
        agentDispatchMs: 310,
        greetingFirstAudioMs: 490,
        turn1GlassToGlassMs: 910,
        bargeInStopMs: 215,
        teardownOk: true,
        teardownActiveCallsDelta: 0,
      },
    });

    const res = await processCanaryProbeReport(failReport, {
      projectId: 'johnb-2025',
      agentVersion: VALID_SHA,
      runUrl: 'https://github.com/ferni-ai/voiceai/actions/runs/987654321',
      slackWebhookUrl: 'https://hooks.slack.test/services/T/B/X',
      insertAll,
      queryRecentRuns,
      writeTimeSeries,
      postSlack,
      logError,
      envVars: { CANARY_METRICS_EXPORT: 'on' },
    });

    expect(res.metricsExported).toBe(true);
    expect(res.metricsCount).toBe(3);
    expect(writeTimeSeries).toHaveBeenCalledTimes(1);
    const exportedSeries = writeTimeSeries.mock.calls[0][1];
    expect(exportedSeries.map((s) => s.metric.type)).toEqual([
      'custom.googleapis.com/ferni/voice_canary/pass',
      'custom.googleapis.com/ferni/voice_canary/turn1_g2g_ms',
      'custom.googleapis.com/ferni/voice_canary/barge_in_ms',
    ]);

    expect(res.escalation.shouldEscalate).toBe(true);
    expect(res.escalation.escalationReason).toBe('prod_hard_failure');
    expect(res.slackSent).toBe(true);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0][0]).toMatchObject({
      severity: 'ERROR',
      opsAlert: 'voice-canary:prod',
      failReason: 'SILENT_OUTPUT',
      strikeCount: 1,
      teardownOk: true,
    });
    expect(postSlack).toHaveBeenCalledTimes(1);
    expect(postSlack.mock.calls[0][1].text).toContain('[opsAlert:voice-canary:prod]');
  });

  it('still escalates prod hard failure and formats clean alert even if BQ history query fails', async () => {
    const insertAll = vi.fn(async () => ({}));
    const queryRecentRuns = vi.fn(async () => {
      throw new Error('BQ timeout for Sam Rivera sam@example.com');
    });
    const logError = vi.fn();
    const logWarn = vi.fn();

    const res = await processCanaryProbeReport(
      makePassingReport({ env: 'prod', passed: false, failCodes: ['CONNECT_FAILED'] }),
      { insertAll, queryRecentRuns, logError, logWarn, envVars: { CANARY_METRICS_EXPORT: 'off' } }
    );

    expect(res.queryFailed).toBe(true);
    expect(res.escalation.shouldEscalate).toBe(true);
    expect(logWarn).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify([logWarn.mock.calls, logError.mock.calls])).not.toMatch(
      /Sam Rivera|sam@example\.com/
    );
  });

  it('drops non-GitHub runUrl from opsAlert and Slack payloads', () => {
    const row = buildCanaryBqRow(
      makePassingReport({ env: 'prod', passed: false, failCodes: ['SILENT_OUTPUT'] })
    );
    const esc = evaluateCanaryEscalation(row, []);
    const payload = formatOpsAlertPayload(row, esc, {
      runUrl: 'https://evil.example/Sam-Rivera?email=sam@example.com',
    });
    expect(payload).not.toHaveProperty('runUrl');
    const slack = formatSlackPayload(payload);
    expect(slack.text).not.toContain('evil.example');
    expect(buildCanaryTimeSeries(row, 'johnb-2025')).toHaveLength(3);
  });
});

describe('.github/workflows/synthetic-voice-canary.yml hardening', () => {
  const wfPath = join(ROOT, '.github/workflows/synthetic-voice-canary.yml');
  const rawYaml = readFileSync(wfPath, 'utf8');
  const wf = parseYaml(rawYaml);

  it('defines 15m/30m schedules, workflow_dispatch, least-privilege permissions, concurrency, and timeout', () => {
    const crons = wf.on.schedule.map((s) => s.cron);
    expect(crons).toEqual(['*/15 * * * *', '*/30 * * * *']);
    expect(wf.on.workflow_dispatch.inputs.target_env.options).toEqual(['dev', 'prod', 'both']);
    expect(wf.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    expect(wf.jobs['resolve-targets'].if).toContain("vars.SYNTHETIC_VOICE_CANARY == 'on'");
    expect(wf.jobs.canary['timeout-minutes']).toBe(10);
    expect(wf.jobs.canary.concurrency.group).toContain('synthetic-voice-canary-');
  });

  it('SHA-pins all actions, uses OIDC GCP auth, and forbids inline ${{ }} in run blocks', () => {
    const steps = [...wf.jobs['resolve-targets'].steps, ...wf.jobs.canary.steps];
    for (const step of steps) {
      if (typeof step.uses === 'string') {
        expect(step.uses, `unpinned action: ${step.uses}`).toMatch(/@[0-9a-f]{40}$/);
      }
      if (typeof step.run === 'string') {
        expect(step.run, `inline expression in run step "${step.name}"`).not.toContain('${{');
      }
    }
    const authStep = wf.jobs.canary.steps.find(
      (s) => typeof s.uses === 'string' && s.uses.startsWith('google-github-actions/auth@')
    );
    expect(authStep).toBeDefined();
    expect(authStep.with).toHaveProperty('workload_identity_provider');
    expect(authStep.with).toHaveProperty('service_account');
    expect(authStep.with).not.toHaveProperty('credentials_json');
    expect(rawYaml).not.toContain('GCP_SA_KEY');
  });
});
