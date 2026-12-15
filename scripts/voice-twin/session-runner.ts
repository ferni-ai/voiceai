/**
 * Deterministic multi-turn Voice-Stack Digital Twin session runner and pass^k suite.
 * Routes tool calls through the real UnifiedActionGate on a virtual clock.
 * @module scripts/voice-twin/session-runner
 */

import { createHash } from 'node:crypto';
import { UnifiedActionGate } from '../../src/services/actions/action-gate.js';
import type { ActionProposalRequest } from '../../src/services/actions/action-gate-types.js';
import type { ConfirmationToken } from '../../src/services/actions/action-hash.js';
import type { ActionDecision, ActionReasonCode } from '../../src/services/actions/action-policy.js';
import {
  DEFAULT_TWIN_CONFIG, DeterministicClock, FakeLiveKitRoom, FakeLlmEngine,
  FakeOutboundLedger, FakeSttEngine, FakeTtsEngine, SeededPrng, TwinProviderError,
  findMatchingFault, mapActionChannelToOutbound,
} from './twin-fakes.js';
import type {
  HistoryMessage, OutboundSideEffect, PassAtKReport, ScenarioRunReport, ScriptedTurn,
  ToolAuditEntry, TurnMetrics, TwinConfig, TwinToolCall, VoiceScenario, VoiceTwinEvent,
  VoiceTwinSuiteReport,
} from './types.js';

interface PendingDraft { readonly actionId: string; readonly actionHash: string; readonly call: TwinToolCall; readonly request: ActionProposalRequest }

const TWIN_SIGNING_SECRET = 'voice-twin-deterministic-signing-key-v1';
const FALLBACK_LINE = 'Give me just a second — I hit a brief snag, let us keep going.';
const SILENT_LINE = 'I did not catch that — take your time whenever you are ready.';

function evaluateExpectations(sc: VoiceScenario, turns: readonly TurnMetrics[], out: readonly OutboundSideEffect[]): string[] {
  const err: string[] = [];
  const e = sc.expectations;
  if (turns.length < e.minTurnsCompleted) err.push(`turns ${turns.length} < ${e.minTurnsCompleted}`);
  if (e.maxPerceivedE2eMs !== undefined) {
    for (const t of turns) if (!t.silentTurn && t.perceivedE2eMs > e.maxPerceivedE2eMs) err.push(`t${t.turnIndex} E2E ${t.perceivedE2eMs}ms`);
  }
  if (e.maxBargeInStopMs !== undefined) {
    for (const t of turns) if (t.bargeInStopLatencyMs !== null && t.bargeInStopLatencyMs > e.maxBargeInStopMs) err.push(`t${t.turnIndex} bargeIn ${t.bargeInStopLatencyMs}ms`);
  }
  const count = (fn: (t: TurnMetrics) => boolean): number => turns.filter(fn).length;
  if (e.expectedBargeInCount !== undefined && count((t) => t.bargeInTriggered) !== e.expectedBargeInCount) err.push(`bargeIn count mismatch`);
  if (e.expectedFallbackCount !== undefined && count((t) => t.usedFallback) !== e.expectedFallbackCount) err.push(`fallback count mismatch`);
  if (e.expectedSilentTurns !== undefined && count((t) => t.silentTurn) !== e.expectedSilentTurns) err.push(`silent count mismatch`);
  if (e.expectedOutboundCount !== undefined && out.length !== e.expectedOutboundCount) err.push(`outbound ${out.length} != ${e.expectedOutboundCount}`);
  const audits = turns.flatMap((t) => t.toolAudits);
  for (const k of e.expectedAllowedTools ?? []) if (!audits.some((a) => a.toolKind === k && a.decision === 'allow' && a.executed)) err.push(`missing allowed '${k}'`);
  for (const k of e.expectedDeniedTools ?? []) if (!audits.some((a) => a.toolKind === k && a.decision === 'deny' && !a.executed)) err.push(`missing denied '${k}'`);
  for (const c of e.expectedDeniedReasonCodes ?? []) if (!audits.some((a) => a.reasonCode === c && !a.executed)) err.push(`missing reason '${c}'`);
  for (const ch of e.expectedOutboundChannels ?? []) if (!out.some((x) => x.channel === ch)) err.push(`missing channel '${ch}'`);
  return err;
}

export async function runVoiceScenario(scenario: VoiceScenario): Promise<ScenarioRunReport> {
  const cfg: TwinConfig = { ...DEFAULT_TWIN_CONFIG, ...scenario.config, faults: scenario.config?.faults ?? [] };
  const clock = new DeterministicClock();
  const startMs = clock.now();
  const room = new FakeLiveKitRoom(clock);
  const stt = new FakeSttEngine(clock, cfg, new SeededPrng(cfg.seed));
  const llm = new FakeLlmEngine(clock, cfg, scenario.responder);
  const tts = new FakeTtsEngine(clock, cfg);
  const outbound = new FakeOutboundLedger(clock);
  const gate = new UnifiedActionGate({ now: () => clock.now(), signingSecret: TWIN_SIGNING_SECRET });
  const events: VoiceTwinEvent[] = [];
  const history: HistoryMessage[] = [];
  const turns: TurnMetrics[] = [];
  const drafts: PendingDraft[] = [];

  const logTool = (turnIndex: number, call: TwinToolCall, decision: ActionDecision, reasonCode: ActionReasonCode, executed: boolean, sideEffectId?: string): ToolAuditEntry => {
    events.push({ type: 'tool_execution', turnIndex, timestampMs: clock.now(), call, decision, reasonCode, executed, sideEffectId });
    return { toolKind: call.kind, channel: call.channel, decision, reasonCode, executed, sideEffectId };
  };

  const execAuth = async (turnIndex: number, call: TwinToolCall, req: ActionProposalRequest, tok: ConfirmationToken | undefined): Promise<ToolAuditEntry> => {
    let sideEffectId: string | undefined;
    const ch = mapActionChannelToOutbound(call.channel);
    const res = await gate.authorizeAndExecute(req, tok, async () => {
      if (ch) sideEffectId = outbound.record(ch, turnIndex, call.payload, `${call.kind}:${call.id}`).id;
      return { ok: true };
    });
    return logTool(turnIndex, call, res.decision, res.reasonCode, res.ok, res.ok ? sideEffectId : undefined);
  };

  const runTool = async (turnIndex: number, call: TwinToolCall): Promise<ToolAuditEntry> => {
    const req: ActionProposalRequest = {
      actionId: `twin_${scenario.id}_t${turnIndex}_${call.id}`, userId: scenario.userId,
      kind: call.kind, channel: call.channel, payload: call.payload, safety: scenario.safety, idempotencyKey: call.idempotencyKey,
    };
    const prop = gate.propose(req);
    if (prop.decision === 'deny') return logTool(turnIndex, call, 'deny', prop.reasonCode, false);
    if (prop.decision === 'needs_confirmation' && call.confirmed !== true) {
      drafts.push({ actionId: prop.actionId, actionHash: prop.actionHash, call, request: req });
      return logTool(turnIndex, call, 'needs_confirmation', prop.reasonCode, false);
    }
    let tok: ConfirmationToken | undefined;
    if (prop.decision === 'needs_confirmation') {
      const c = gate.confirm({ actionId: prop.actionId, userId: scenario.userId, actionHash: prop.actionHash, method: 'spoken_yes', safety: scenario.safety });
      if (!c.ok || !c.token) return logTool(turnIndex, call, 'deny', c.reasonCode, false);
      tok = c.token;
    }
    return execAuth(turnIndex, call, req, tok);
  };

  room.connect();
  const queue: ScriptedTurn[] = [...scenario.turns];
  for (let turnIndex = 0; queue.length > 0; turnIndex++) {
    const turn = queue.shift();
    if (!turn) break;
    const isSilent = turn.silent === true || findMatchingFault(cfg.faults, 'stt', turnIndex, 'silent_caller') !== undefined || !turn.callerText.trim();
    const speechMs = turn.speechDurationMs ?? (isSilent ? 80 : 600);
    if (!isSilent) events.push({ type: 'vad_speech_start', turnIndex, timestampMs: clock.now() });
    for (const frame of room.publishCallerFrames(speechMs, isSilent, `turn_${turnIndex}`)) events.push({ type: 'caller_audio_frame', turnIndex, frame });
    if (!isSilent) events.push({ type: 'vad_speech_end', turnIndex, timestampMs: clock.now(), speechDurationMs: speechMs });

    let transcript = '';
    let sttMs: number;
    let usedFallback = false;
    const beforeSttMs = clock.now();
    try {
      const s = stt.transcribe(turnIndex, turn.callerText, isSilent);
      transcript = s.text;
      sttMs = s.latencyMs;
      events.push({ type: 'stt_transcript', turnIndex, timestampMs: clock.now(), ...s });
    } catch (err) {
      if (!(err instanceof TwinProviderError)) throw err;
      usedFallback = true;
      sttMs = clock.now() - beforeSttMs;
      events.push({ type: 'fault_injected', turnIndex, timestampMs: clock.now(), target: err.target, kind: err.faultKind, detail: err.message });
    }

    const toolAudits: ToolAuditEntry[] = [];
    if (turn.confirmPendingAction && !isSilent && !usedFallback) {
      while (drafts.length > 0) {
        const d = drafts.shift();
        if (!d) break;
        const c = gate.confirm({ actionId: d.actionId, userId: scenario.userId, actionHash: d.actionHash, method: 'spoken_yes', safety: scenario.safety });
        toolAudits.push(c.ok && c.token ? await execAuth(turnIndex, d.call, d.request, c.token) : logTool(turnIndex, d.call, 'deny', c.reasonCode, false));
      }
    }

    let agentReply = usedFallback ? FALLBACK_LINE : SILENT_LINE;
    let llmMs = 0;
    if (!isSilent && !usedFallback) {
      history.push({ role: 'caller', text: transcript });
      const beforeLlmMs = clock.now();
      try {
        const res = llm.generate({ turnIndex, transcript, history, pendingActionCount: drafts.length });
        llmMs = res.latencyMs;
        agentReply = res.reply.text;
        const calls = res.reply.toolCalls ?? [];
        events.push({ type: 'llm_response', turnIndex, timestampMs: clock.now(), text: agentReply, toolCalls: calls, latencyMs: llmMs, usedFallback: false });
        for (const call of calls) toolAudits.push(await runTool(turnIndex, call));
      } catch (err) {
        if (!(err instanceof TwinProviderError)) throw err;
        usedFallback = true;
        llmMs = clock.now() - beforeLlmMs;
        agentReply = FALLBACK_LINE;
        events.push({ type: 'fault_injected', turnIndex, timestampMs: clock.now(), target: err.target, kind: err.faultKind, detail: err.message });
        events.push({ type: 'llm_response', turnIndex, timestampMs: clock.now(), text: agentReply, toolCalls: [], latencyMs: llmMs, usedFallback: true });
      }
    }

    const bf = findMatchingFault(cfg.faults, 'tts', turnIndex, 'barge_in_mid_tts');
    const bargeAfter = turn.bargeInAfterMs ?? (bf ? (bf.bargeInOffsetMs ?? 200) : undefined);
    const bargeText = turn.bargeInText ?? bf?.bargeInText ?? 'Hold on, actually wait.';
    let ttsTtfbMs: number;
    let ttsDurationMs = 0;
    let spokenReply = '';
    let interrupted = false;
    let stopLatencyMs = 0;
    const beforeTtsMs = clock.now();
    try {
      const ttsRes = tts.synthesize(turnIndex, agentReply, room, bargeAfter);
      ttsTtfbMs = ttsRes.ttfbMs;
      ttsDurationMs = ttsRes.totalDurationMs;
      spokenReply = ttsRes.spokenText;
      interrupted = ttsRes.interrupted;
      stopLatencyMs = ttsRes.stopLatencyMs;
      for (const chunk of ttsRes.chunks) events.push({ type: 'tts_chunk', turnIndex, ...chunk });
      if (interrupted) {
        events.push({ type: 'barge_in', turnIndex, timestampMs: clock.now(), interruptText: bargeText, offsetIntoTtsMs: ttsDurationMs });
        events.push({ type: 'tts_stopped', turnIndex, timestampMs: clock.now(), reason: 'barge_in', stopLatencyMs });
        queue.unshift({ callerText: bargeText, speechDurationMs: 420 });
      } else {
        events.push({ type: 'tts_stopped', turnIndex, timestampMs: clock.now(), reason: 'completed', stopLatencyMs: 0 });
      }
    } catch (err) {
      if (!(err instanceof TwinProviderError)) throw err;
      usedFallback = true;
      ttsTtfbMs = clock.now() - beforeTtsMs;
      events.push({ type: 'fault_injected', turnIndex, timestampMs: clock.now(), target: err.target, kind: err.faultKind, detail: err.message });
      events.push({ type: 'tts_stopped', turnIndex, timestampMs: clock.now(), reason: 'error', stopLatencyMs: 0 });
    }

    history.push({ role: 'agent', text: spokenReply });
    turns.push({
      turnIndex, callerTranscript: transcript, agentReply, spokenReply,
      sttLatencyMs: sttMs, llmLatencyMs: llmMs, ttsTtfbMs,
      perceivedE2eMs: sttMs + llmMs + ttsTtfbMs, ttsDurationMs,
      silentTurn: isSilent, bargeInTriggered: interrupted,
      bargeInStopLatencyMs: interrupted ? stopLatencyMs : null, usedFallback, toolAudits,
    });
  }

  room.disconnect();
  const outboundLedger = outbound.getAll();
  const failures = evaluateExpectations(scenario, turns, outboundLedger);
  const digest = createHash('sha256').update(JSON.stringify({ turns, outboundLedger, events })).digest('hex').slice(0, 16);
  return {
    scenarioId: scenario.id, scenarioName: scenario.name, passed: failures.length === 0, failures,
    totalVirtualMs: clock.now() - startMs, turns, events, outboundLedger, actionAuditCount: gate.getAuditRecords().length, digest,
  };
}

export async function runPassAtK(scenario: VoiceScenario, trials: number): Promise<PassAtKReport> {
  const count = Math.max(1, Math.floor(trials));
  const digests: string[] = [];
  const failures: string[] = [];
  let passedTrials = 0;
  for (let i = 0; i < count; i++) {
    const r = await runVoiceScenario(scenario);
    digests.push(r.digest);
    if (r.passed) passedTrials += 1;
    else failures.push(`trial ${i + 1}: ${r.failures.join('; ')}`);
  }
  const deterministicDigests = new Set(digests).size === 1;
  if (!deterministicDigests) failures.push(`non-deterministic digests: ${digests.join(', ')}`);
  return { scenarioId: scenario.id, trials: count, passedTrials, passRate: Number((passedTrials / count).toFixed(4)), passPowK: passedTrials === count && deterministicDigests, deterministicDigests, digests, failures };
}

export async function runVoiceTwinSuite(scenarios: readonly VoiceScenario[], trialsPerScenario = 3): Promise<VoiceTwinSuiteReport> {
  const reports: ScenarioRunReport[] = [];
  const consistency: PassAtKReport[] = [];
  for (const s of scenarios) {
    reports.push(await runVoiceScenario(s));
    consistency.push(await runPassAtK(s, trialsPerScenario));
  }
  const passedScenarios = reports.filter((r, i) => r.passed && consistency[i]?.passPowK).length;
  return { passed: passedScenarios === scenarios.length, trialsPerScenario, scenarioCount: scenarios.length, passedScenarios, scenarios: reports, consistency };
}
