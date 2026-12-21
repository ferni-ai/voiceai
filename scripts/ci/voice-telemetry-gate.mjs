#!/usr/bin/env node
/**
 * SOTA Live Voice Telemetry & Regression Gate.
 *
 * Evaluates live TurnBench scorecards (`*.score.json`) alongside worker NDJSON telemetry
 * (`TURN_RECEIPT`, `LOOP_STALL`, `SMART_TURN_EOT_DECISION`) to block regressions that
 * offline mocks miss:
 *   1. Main-thread event-loop stalls during `thinking` / `speaking` (> 150 ms)
 *   2. Vertex explicit context cache busts on Turn 2+ (< 70% hit ratio)
 *   3. False-start captions or leaked SSML/bracket markup in captions
 *   4. External `replyDelayMs.p50` regression vs baseline (> 250 ms)
 *
 * Usage:
 *   node scripts/ci/voice-telemetry-gate.mjs --score <score.json> [--baseline <base.json>] [--logs <worker.log>] [--markdown]
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const TELEMETRY_LIMITS = {
  maxActiveLoopStallMs: 250,
  minTurn2CacheHitRatio: 0.7,
  maxReplyDelayRegressionMs: 250,
  maxFalseStarts: 0,
  maxMarkupLeaks: 0,
  maxWorkerRssMb: 1800,
  maxWorkerRecycles: 0,
  maxBcSteppedOnRate: 0.25,
  maxInterruptStopP50Ms: 800,
  minBackchannelSurvivalRate: 0.9,
};

/** Parse worker NDJSON log text into structured voice runtime metrics. */
export function parseWorkerTelemetryLog(rawLog) {
  const receipts = [];
  const activeLoopStalls = [];
  let smartTurnOnnxDecisions = 0;
  let peakWorkerRssMb = null;
  let workerRecycles = 0;

  for (const line of String(rawLog ?? '').split('\n')) {
    if (!line.includes('{') || line.includes('EFFECTIVE_SETTINGS')) continue;
    if (line.includes('WORKER_RECYCLE')) workerRecycles += 1;
    const start = line.indexOf('{');
    let obj;
    try {
      obj = JSON.parse(line.slice(start));
    } catch {
      continue;
    }
    const rssVal = Number(obj.rssMb ?? obj.memoryMB ?? Number.NaN);
    if (Number.isFinite(rssVal) && rssVal > 0) {
      peakWorkerRssMb = peakWorkerRssMb === null ? rssVal : Math.max(peakWorkerRssMb, rssVal);
    }
    if (obj.msg === 'TURN_RECEIPT') {
      receipts.push({
        turn: Number(obj.turn ?? receipts.length + 1),
        eouDelayMs: obj.timing?.eouDelayMs ?? null,
        transcriptionDelayMs: obj.timing?.transcriptionDelayMs ?? null,
        llmTtftMs: obj.timing?.llmTtftMs ?? null,
        firstAudioMs: obj.timing?.firstAudioMs ?? null,
        pauseHoldMs: obj.pauseHoldMs ?? 0,
        toolsOffered: obj.tools?.offered ?? null,
        cacheOutcome: obj.explicitCache?.outcome ?? null,
        cacheHitRatio: obj.explicitCache?.cacheHitRatio ?? null,
      });
    } else if (obj.msg === 'LOOP_STALL') {
      const state = String(obj.agentState ?? '');
      const ms = Number(obj.ms ?? 0);
      if ((state === 'thinking' || state === 'speaking') && Number.isFinite(ms)) {
        activeLoopStalls.push({ state, ms, sinceStartMs: obj.sinceStartMs ?? null });
      }
    } else if (
      obj.msg === 'SMART_TURN_EOT_DECISION' &&
      obj.source === 'onnx_acoustic_eot'
    ) {
      smartTurnOnnxDecisions += 1;
    }
  }

  return { receipts, activeLoopStalls, smartTurnOnnxDecisions, peakWorkerRssMb, workerRecycles };
}

/** Evaluate TurnBench score + worker telemetry against SOTA regression gates. */
export function evaluateVoiceTelemetryGate({
  score = null,
  baselineScore = null,
  workerLog = '',
  limits = TELEMETRY_LIMITS,
}) {
  const telemetry = parseWorkerTelemetryLog(workerLog);
  const failures = [];
  const checks = [];

  const severeStalls = telemetry.activeLoopStalls.filter(
    (s) => s.ms > limits.maxActiveLoopStallMs
  );
  checks.push({
    name: 'active_loop_stalls',
    ok: severeStalls.length === 0,
    value: severeStalls.length,
    threshold: `0 stalls > ${limits.maxActiveLoopStallMs} ms`,
  });
  if (severeStalls.length > 0) {
    failures.push(
      `Detected ${severeStalls.length} active LOOP_STALL(s) > ${limits.maxActiveLoopStallMs} ms (worst: ${Math.max(...severeStalls.map((s) => s.ms))} ms)`
    );
  }

  const turn2Cached = telemetry.receipts.filter(
    (r) => r.turn >= 2 && r.cacheOutcome !== null && r.cacheOutcome !== 'bypass'
  );
  const minCacheHit =
    turn2Cached.length > 0
      ? Math.min(...turn2Cached.map((r) => Number(r.cacheHitRatio ?? 0)))
      : null;
  const cacheOk = minCacheHit === null || minCacheHit >= limits.minTurn2CacheHitRatio;
  checks.push({
    name: 'vertex_explicit_cache_turn2_plus',
    ok: cacheOk,
    value: minCacheHit !== null ? Number(minCacheHit.toFixed(3)) : null,
    threshold: `>= ${limits.minTurn2CacheHitRatio}`,
  });
  if (!cacheOk) {
    failures.push(
      `Vertex explicit cache busted on Turn 2+ (min cacheHitRatio=${minCacheHit?.toFixed(3)} < ${limits.minTurn2CacheHitRatio})`
    );
  }

  if (telemetry.peakWorkerRssMb !== null) {
    const rssOk = telemetry.peakWorkerRssMb <= limits.maxWorkerRssMb;
    checks.push({
      name: 'worker_peak_rss_mb',
      ok: rssOk,
      value: telemetry.peakWorkerRssMb,
      threshold: `<= ${limits.maxWorkerRssMb} MB`,
    });
    if (!rssOk) {
      failures.push(
        `Worker RSS spiked to ${telemetry.peakWorkerRssMb} MB (exceeds ${limits.maxWorkerRssMb} MB)`
      );
    }
  }

  if (workerLog.length > 0) {
    const recyclesOk = telemetry.workerRecycles <= limits.maxWorkerRecycles;
    checks.push({
      name: 'worker_recycles',
      ok: recyclesOk,
      value: telemetry.workerRecycles,
      threshold: `<= ${limits.maxWorkerRecycles}`,
    });
    if (!recyclesOk) {
      failures.push(
        `Worker recycled ${telemetry.workerRecycles} time(s) during call (exceeds ${limits.maxWorkerRecycles})`
      );
    }
  }

  if (score) {
    const falseStarts = Number(score.falseStartCaptions ?? 0);
    const markupLeaks = Number(score.markupInCaptions ?? 0);
    const p50 = score.replyDelayMs?.p50 ?? null;
    const baseP50 = baselineScore?.replyDelayMs?.p50 ?? null;

    checks.push({
      name: 'false_start_captions',
      ok: falseStarts <= limits.maxFalseStarts,
      value: falseStarts,
      threshold: `<= ${limits.maxFalseStarts}`,
    });
    if (falseStarts > limits.maxFalseStarts) {
      failures.push(`falseStartCaptions=${falseStarts} exceeds ${limits.maxFalseStarts}`);
    }

    checks.push({
      name: 'caption_markup_leaks',
      ok: markupLeaks <= limits.maxMarkupLeaks,
      value: markupLeaks,
      threshold: `<= ${limits.maxMarkupLeaks}`,
    });
    if (markupLeaks > limits.maxMarkupLeaks) {
      failures.push(`markupInCaptions=${markupLeaks} exceeds ${limits.maxMarkupLeaks}`);
    }

    if (typeof p50 === 'number' && typeof baseP50 === 'number') {
      const delta = p50 - baseP50;
      const latOk = delta <= limits.maxReplyDelayRegressionMs;
      checks.push({
        name: 'reply_delay_p50_delta_ms',
        ok: latOk,
        value: delta,
        threshold: `<= +${limits.maxReplyDelayRegressionMs} ms`,
      });
      if (!latOk) {
        failures.push(
          `replyDelayMs.p50 regressed by +${delta} ms (${baseP50} ms -> ${p50} ms)`
        );
      }
    }
    const bcSteppedOn = score.presence?.bcSteppedOnRate ?? null;
    if (typeof bcSteppedOn === 'number' && Number(score.presence?.bcHeardOffsetMs?.n ?? 0) > 0) {
      const bcOk = bcSteppedOn <= limits.maxBcSteppedOnRate;
      checks.push({
        name: 'bc_stepped_on_rate',
        ok: bcOk,
        value: Number(bcSteppedOn.toFixed(2)),
        threshold: `<= ${limits.maxBcSteppedOnRate}`,
      });
      if (!bcOk) {
        failures.push(`bcSteppedOnRate=${bcSteppedOn.toFixed(2)} exceeds ${limits.maxBcSteppedOnRate}`);
      }
    }
    const stopP50 = score.talkOver?.interruptStopMs?.p50 ?? null;
    if (typeof stopP50 === 'number' && Number(score.talkOver?.interrupts ?? 0) > 0) {
      const stopOk = stopP50 <= limits.maxInterruptStopP50Ms;
      checks.push({ name: 'duplex_interrupt_stop_p50_ms', ok: stopOk, value: stopP50, threshold: `<= ${limits.maxInterruptStopP50Ms} ms` });
      if (!stopOk) failures.push(`interruptStopMs.p50=${stopP50} ms exceeds ${limits.maxInterruptStopP50Ms} ms`);
    }
    const bcTotal = Number(score.talkOver?.backchannels ?? 0);
    if (bcTotal > 0) {
      const survived = bcTotal - Number(score.talkOver?.backchannelStoppedAgent ?? 0);
      const survRate = Number((survived / bcTotal).toFixed(2));
      const survOk = survRate >= limits.minBackchannelSurvivalRate;
      checks.push({ name: 'duplex_backchannel_survival_rate', ok: survOk, value: survRate, threshold: `>= ${limits.minBackchannelSurvivalRate}` });
      if (!survOk) failures.push(`backchannelSurvivalRate=${survRate} below ${limits.minBackchannelSurvivalRate}`);
    }
  }

  return {
    ok: failures.length === 0,
    failures,
    checks,
    summary: {
      receiptsCount: telemetry.receipts.length,
      smartTurnOnnxDecisions: telemetry.smartTurnOnnxDecisions,
      minTurn2CacheHitRatio: minCacheHit,
      severeActiveLoopStalls: severeStalls.length,
      peakWorkerRssMb: telemetry.peakWorkerRssMb,
      workerRecycles: telemetry.workerRecycles,
      replyDelayP50Ms: score?.replyDelayMs?.p50 ?? null,
      interruptStopP50Ms: score?.talkOver?.interruptStopMs?.p50 ?? null,
      compositeScore: score?.temporalPhysics?.compositeScore ?? null,
    },
  };
}

/** Render a concise GitHub PR comment table for the telemetry gate result. */
export function formatTelemetryMarkdown(result) {
  const badge = result.ok ? 'PASS' : 'FAIL';
  const rows = result.checks.map(
    (c) => `| \`${c.name}\` | ${c.ok ? 'PASS' : 'FAIL'} | \`${c.value ?? 'n/a'}\` | ${c.threshold} |`
  );
  return [
    `### Voice Telemetry Gate: **${badge}**`,
    '',
    '| Check | Status | Value | Gate |',
    '| :--- | :---: | :---: | :--- |',
    ...rows,
    ...(result.failures.length > 0
      ? ['', '**Blocking regressions:**', ...result.failures.map((f) => `- ${f}`)]
      : []),
  ].join('\n');
}

function parseArgs(argv) {
  const out = { score: null, baseline: null, logs: null, markdown: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--score') out.score = argv[++i];
    else if (argv[i] === '--baseline') out.baseline = argv[++i];
    else if (argv[i] === '--logs') out.logs = argv[++i];
    else if (argv[i] === '--markdown') out.markdown = true;
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = parseArgs(process.argv.slice(2));
  const score = args.score ? JSON.parse(readFileSync(args.score, 'utf8')) : null;
  const baselineScore = args.baseline ? JSON.parse(readFileSync(args.baseline, 'utf8')) : null;
  const workerLog = args.logs ? readFileSync(args.logs, 'utf8') : '';
  const result = evaluateVoiceTelemetryGate({ score, baselineScore, workerLog });
  console.log(args.markdown ? formatTelemetryMarkdown(result) : JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
