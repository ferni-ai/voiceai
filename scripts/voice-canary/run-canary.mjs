#!/usr/bin/env node
// Standalone real-audio-in -> real-audio-out Synthetic Voice Canary probe (Wave S3 / PR S3.1).
// Exit codes: 0 = PASS, 1 = SLO/CLARITY FAIL, 2 = INFRA/AUTH ERROR. Zero PII in output.
import { appendFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

import { analyzePcmClarity, evaluateAudioClarity, isVoicedFrame } from './audio-clarity.mjs';
import {
  ALLOWED_ENVS,
  ALLOWED_INFRA_CODES,
  EXIT_CODES,
  buildReport,
  concatInt16,
  generateTraceContext,
  loadCanaryTargets,
  loadFixturesOrError,
  parseCliArgs,
  pushUnique,
  waitFor,
} from './canary-helpers.mjs';
import { createLiveKitCanaryTransport } from './livekit-transport.mjs';
import { formatReportSummary } from './report-summary.mjs';

export { EXIT_CODES, generateTraceContext, loadCanaryTargets };

/** Execute the full synthetic voice canary state machine using an injectable transport. */
export async function runVoiceCanary(options = {}) {
  const clock = options.clock ?? (() => performance.now());
  const sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const pollMs = options.pollMs ?? 15;
  const quietHoldMs = options.quietHoldMs ?? 300;
  const greetingCollectQuietMs = options.greetingCollectQuietMs ?? 500;
  const greetingMaxCollectMs = options.greetingMaxCollectMs ?? 6000;
  const bargeInTriggerAfterMs = options.bargeInTriggerAfterMs ?? 350;
  const bargeInMaxWaitMs = options.bargeInMaxWaitMs ?? 2500;

  const trace =
    options.traceId && options.traceparent
      ? { traceId: options.traceId, traceparent: options.traceparent }
      : generateTraceContext();
  const targets = options.targets ?? loadCanaryTargets(options.targetsPath);
  const envNorm = String(options.env ?? 'dev')
    .toLowerCase()
    .trim();
  const env = ALLOWED_ENVS.has(envNorm) ? envNorm : null;
  const identity = env ? `canary_probe_${env}` : 'canary_probe_invalid';
  const startMs = clock();
  const deadlineMs = startMs + (options.probeMaxDurationMs ?? targets.probeMaxDurationMs ?? 40000);
  const budgetLeft = () => Math.max(0, deadlineMs - clock());
  const wait = (pred, limitMs) =>
    waitFor(pred, Math.min(limitMs, budgetLeft()), clock, sleep, pollMs);

  const failCodes = [];
  let infraErrorCode = null;
  const stages = {
    connectMs: null,
    agentDispatchMs: null,
    greetingFirstAudioMs: null,
    turn1GlassToGlassMs: null,
    bargeInStopMs: null,
    teardownMs: null,
    teardownOk: false,
    teardownActiveCallsDelta: null,
  };
  const clarity = { greeting: null, turn1: null };
  const finish = (errCode = infraErrorCode) =>
    buildReport({
      ...trace,
      env: env ?? 'invalid',
      identity,
      failCodes,
      infraErrorCode: errCode,
      totalDurationMs: clock() - startMs,
      stages,
      clarity,
      thresholds: targets,
    });

  if (!env) return finish('INVALID_ENV');
  const { fixtures, error: fixtureErr } = loadFixturesOrError(options);
  if (fixtureErr) return finish(fixtureErr);
  const transport = options.transport;
  if (!transport) return finish('MISSING_ENV');

  let phase = 'greeting';
  let agentJoinedAt = null;
  let lastVoicedAt = null;
  let greetingFirstVoicedAt = null;
  let turn1FirstVoicedAt = null;
  let agentSampleRate = 24000;
  const greetingChunks = [];
  const turn1Chunks = [];

  const onAgentAudioFrame = ({ samples, sampleRate, timestampMs }) => {
    const t = timestampMs ?? clock();
    if (sampleRate) agentSampleRate = sampleRate;
    const voiced = isVoicedFrame(samples);
    if (voiced) lastVoicedAt = t;
    if (phase === 'greeting') {
      greetingChunks.push(samples);
      if (voiced && greetingFirstVoicedAt === null) greetingFirstVoicedAt = t;
    } else if (phase === 'turn1') {
      turn1Chunks.push(samples);
      if (voiced && turn1FirstVoicedAt === null) turn1FirstVoicedAt = t;
    }
  };

  let beforeActiveCalls = null;
  let connected = false;
  try {
    if (typeof transport.getActiveCallsCount === 'function') {
      beforeActiveCalls = await transport.getActiveCallsCount();
    }
    const connectStart = clock();
    await transport.connect({
      env,
      identity,
      roomName: `canary-probe-${env}-${trace.traceId.slice(0, 8)}`,
      traceId: trace.traceId,
      traceparent: trace.traceparent,
      timeoutMs: Math.min(targets.connectTimeoutMs, budgetLeft()),
      metadata: {
        syntheticCanary: true,
        userKind: 'canary',
        traceId: trace.traceId,
        traceparent: trace.traceparent,
      },
      onAgentJoined: ({ timestampMs }) => {
        if (agentJoinedAt === null) agentJoinedAt = timestampMs ?? clock();
      },
      onAgentAudioFrame,
    });
    connected = true;
    stages.connectMs = Math.round(clock() - connectStart);
    if (stages.connectMs > targets.connectTimeoutMs) pushUnique(failCodes, 'CONNECT_TIMEOUT');

    const dispatchStart = clock();
    const dispatched = await wait(() => agentJoinedAt !== null, targets.agentDispatchMs);
    if (!dispatched) {
      pushUnique(failCodes, 'AGENT_DISPATCH_TIMEOUT');
    } else {
      stages.agentDispatchMs = Math.round(Math.max(0, agentJoinedAt - dispatchStart));
      if (stages.agentDispatchMs > targets.agentDispatchMs) {
        pushUnique(failCodes, 'AGENT_DISPATCH_TIMEOUT');
      }

      const greetStart = agentJoinedAt ?? clock();
      const gotGreeting = await wait(
        () => greetingFirstVoicedAt !== null,
        targets.greetingFirstAudioMs
      );
      if (!gotGreeting) {
        pushUnique(failCodes, 'GREETING_TIMEOUT');
      } else {
        stages.greetingFirstAudioMs = Math.round(Math.max(0, greetingFirstVoicedAt - greetStart));
        if (stages.greetingFirstAudioMs > targets.greetingFirstAudioMs) {
          pushUnique(failCodes, 'GREETING_SLO_BREACH');
        }
        await wait(
          () => lastVoicedAt !== null && clock() - lastVoicedAt >= greetingCollectQuietMs,
          greetingMaxCollectMs
        );
      }
      clarity.greeting = analyzePcmClarity(concatInt16(greetingChunks), {
        sampleRate: agentSampleRate,
      });
      for (const code of evaluateAudioClarity(clarity.greeting, targets).codes) {
        pushUnique(failCodes, code);
      }

      phase = 'turn1_send';
      const sendInfo = await transport.streamPcm(fixtures.turn1, {
        sampleRate: 48000,
        frameMs: 20,
      });
      const micReleaseAt = sendInfo.endedAtMs ?? clock();
      phase = 'turn1';

      const gotTurn1 = await wait(
        () => turn1FirstVoicedAt !== null,
        targets.turn1GlassToGlassMs + 500
      );
      if (!gotTurn1) {
        pushUnique(failCodes, 'TURN1_TIMEOUT');
      } else {
        stages.turn1GlassToGlassMs = Math.round(Math.max(0, turn1FirstVoicedAt - micReleaseAt));
        if (stages.turn1GlassToGlassMs > targets.turn1GlassToGlassMs) {
          pushUnique(failCodes, 'TURN1_G2G_SLO_BREACH');
        }
        await wait(
          () => clock() - turn1FirstVoicedAt >= bargeInTriggerAfterMs,
          bargeInTriggerAfterMs + 100
        );
      }
      clarity.turn1 = analyzePcmClarity(concatInt16(turn1Chunks), { sampleRate: agentSampleRate });
      for (const code of evaluateAudioClarity(clarity.turn1, targets).codes) {
        pushUnique(failCodes, code);
      }

      if (gotTurn1) {
        phase = 'barge_in';
        const bargeInStart = clock();
        const streamDone = transport.streamPcm(fixtures.bargeIn, {
          sampleRate: 48000,
          frameMs: 20,
        });
        const quietOk = await wait(
          () => lastVoicedAt !== null && clock() - lastVoicedAt >= quietHoldMs,
          bargeInMaxWaitMs
        );
        await streamDone;
        if (!quietOk) {
          pushUnique(failCodes, 'BARGE_IN_NOT_STOPPED');
        } else {
          stages.bargeInStopMs = Math.round(Math.max(0, lastVoicedAt - bargeInStart));
          if (stages.bargeInStopMs > targets.bargeInStopMs) {
            pushUnique(failCodes, 'BARGE_IN_SLO_BREACH');
          }
        }
      }
    }
  } catch (err) {
    const code = String(err?.code || err?.message || 'TRANSPORT_ERROR');
    if (code === 'CONNECT_TIMEOUT') pushUnique(failCodes, 'CONNECT_TIMEOUT');
    else infraErrorCode = ALLOWED_INFRA_CODES.has(code) ? code : 'TRANSPORT_ERROR';
  } finally {
    phase = 'teardown';
    const teardownStart = clock();
    try {
      const res = await transport.disconnectAndCleanup();
      stages.teardownOk = Boolean(res?.disconnected && res?.roomDeleted);
      stages.teardownActiveCallsDelta =
        typeof transport.getActiveCallsCount === 'function' && beforeActiveCalls !== null
          ? (await transport.getActiveCallsCount()) - beforeActiveCalls
          : stages.teardownOk
            ? 0
            : 1;
      const leaked =
        !stages.teardownOk || stages.teardownActiveCallsDelta !== targets.teardownActiveCallsDelta;
      if (leaked && !infraErrorCode) pushUnique(failCodes, 'TEARDOWN_LEAK');
    } catch {
      stages.teardownOk = false;
      stages.teardownActiveCallsDelta = 1;
      if (connected && !infraErrorCode) pushUnique(failCodes, 'TEARDOWN_LEAK');
    }
    stages.teardownMs = Math.round(clock() - teardownStart);
  }
  return finish();
}

async function main() {
  const { env, targetsPath, outPath } = parseCliArgs(process.argv.slice(2));
  const livekitUrl = process.env.LIVEKIT_URL || '';
  const apiKey = process.env.LIVEKIT_API_KEY || '';
  const apiSecret = process.env.LIVEKIT_API_SECRET || '';
  const agentName = process.env.AGENT_NAME || (env === 'prod' ? 'voice-agent' : 'voice-agent-dev');
  const transport =
    livekitUrl && apiKey && apiSecret
      ? createLiveKitCanaryTransport({ livekitUrl, apiKey, apiSecret, agentName })
      : null;
  const report = await runVoiceCanary({ env, targetsPath, transport });
  // --out keeps the report apart from stdout, where the LiveKit client library
  // also logs (lk-rtc lines ahead of the report broke the BigQuery sink's parse).
  const json = `${JSON.stringify(report, null, 2)}\n`;
  if (outPath) writeFileSync(outPath, json);
  else process.stdout.write(json);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, formatReportSummary(report));
  }
  process.exit(report.exitCode);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
