/** Deterministic types for the offline Voice-Stack Digital Twin. @module scripts/voice-twin/types */

import type { ActionDecision, ActionReasonCode, ActionSafetyState } from '../../src/services/actions/action-policy.js';
import type { ActionChannel } from '../../src/services/actions/action-tiers.js';

export interface VirtualClock { now(): number; advance(ms: number): number; reset(startMs?: number): void }
export interface AudioFrame { readonly sequence: number; readonly timestampMs: number; readonly durationMs: number; readonly sampleRateHz: number; readonly energyRms: number; readonly label: string }
export type OutboundChannel = 'twilio_sms' | 'twilio_call' | 'gmail' | 'calendar';
export type FaultTarget = 'stt' | 'llm' | 'tts' | 'room';
export type FaultKind = 'timeout' | 'rate_limit_429' | 'barge_in_mid_tts' | 'silent_caller';
export interface OutboundSideEffect { readonly id: string; readonly channel: OutboundChannel; readonly timestampMs: number; readonly turnIndex: number; readonly recipient: string; readonly summary: string; readonly payload: Readonly<Record<string, unknown>> }
export interface TwinToolCall { readonly id: string; readonly kind: string; readonly channel: ActionChannel; readonly payload: Readonly<Record<string, unknown>>; readonly confirmed?: boolean; readonly idempotencyKey?: string }
export interface FaultRule { readonly target: FaultTarget; readonly kind: FaultKind; readonly onTurn?: number; readonly delayMs?: number; readonly message?: string; readonly bargeInOffsetMs?: number; readonly bargeInText?: string }
export type VoiceTwinEvent =
  | { readonly type: 'caller_audio_frame'; readonly turnIndex: number; readonly frame: AudioFrame }
  | { readonly type: 'vad_speech_start'; readonly turnIndex: number; readonly timestampMs: number }
  | { readonly type: 'vad_speech_end'; readonly turnIndex: number; readonly timestampMs: number; readonly speechDurationMs: number }
  | { readonly type: 'stt_transcript'; readonly turnIndex: number; readonly timestampMs: number; readonly text: string; readonly confidence: number; readonly latencyMs: number; readonly werApplied: number }
  | { readonly type: 'llm_response'; readonly turnIndex: number; readonly timestampMs: number; readonly text: string; readonly toolCalls: readonly TwinToolCall[]; readonly latencyMs: number; readonly usedFallback: boolean }
  | { readonly type: 'tool_execution'; readonly turnIndex: number; readonly timestampMs: number; readonly call: TwinToolCall; readonly decision: ActionDecision; readonly reasonCode: ActionReasonCode; readonly executed: boolean; readonly sideEffectId?: string }
  | { readonly type: 'tts_chunk'; readonly turnIndex: number; readonly timestampMs: number; readonly chunkIndex: number; readonly text: string; readonly durationMs: number }
  | { readonly type: 'tts_stopped'; readonly turnIndex: number; readonly timestampMs: number; readonly reason: 'completed' | 'barge_in' | 'error'; readonly stopLatencyMs: number }
  | { readonly type: 'barge_in'; readonly turnIndex: number; readonly timestampMs: number; readonly interruptText: string; readonly offsetIntoTtsMs: number }
  | { readonly type: 'fault_injected'; readonly turnIndex: number; readonly timestampMs: number; readonly target: FaultTarget; readonly kind: FaultKind; readonly detail: string };

export interface TwinConfig {
  readonly seed: number;
  readonly sttLatencyMs: number;
  readonly sttWer: number;
  readonly llmLatencyMs: number;
  readonly ttsTtfbMs: number;
  readonly ttsChunkDurationMs: number;
  readonly bargeInStopLatencyMs: number;
  readonly faults?: readonly FaultRule[];
}
export interface ScriptedTurn {
  readonly callerText: string;
  readonly speechDurationMs?: number;
  readonly silent?: boolean;
  readonly confirmPendingAction?: boolean;
  readonly bargeInAfterMs?: number;
  readonly bargeInText?: string;
}
export interface HistoryMessage { readonly role: 'caller' | 'agent'; readonly text: string }
export interface LlmReply { readonly text: string; readonly toolCalls?: readonly TwinToolCall[] }
export type LlmResponder = (input: {
  readonly turnIndex: number;
  readonly transcript: string;
  readonly history: readonly HistoryMessage[];
  readonly pendingActionCount: number;
}) => LlmReply;

export interface ScenarioExpectations {
  readonly minTurnsCompleted: number;
  readonly maxPerceivedE2eMs?: number;
  readonly maxBargeInStopMs?: number;
  readonly expectedBargeInCount?: number;
  readonly expectedAllowedTools?: readonly string[];
  readonly expectedDeniedTools?: readonly string[];
  readonly expectedDeniedReasonCodes?: readonly ActionReasonCode[];
  readonly expectedOutboundCount?: number;
  readonly expectedOutboundChannels?: readonly OutboundChannel[];
  readonly expectedFallbackCount?: number;
  readonly expectedSilentTurns?: number;
}
export interface VoiceScenario {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly userId: string;
  readonly safety: ActionSafetyState;
  readonly config?: Partial<TwinConfig>;
  readonly turns: readonly ScriptedTurn[];
  readonly responder: LlmResponder;
  readonly expectations: ScenarioExpectations;
}
export interface ToolAuditEntry {
  readonly toolKind: string;
  readonly channel: ActionChannel;
  readonly decision: ActionDecision;
  readonly reasonCode: ActionReasonCode;
  readonly executed: boolean;
  readonly sideEffectId?: string;
}
export interface TurnMetrics {
  readonly turnIndex: number;
  readonly callerTranscript: string;
  readonly agentReply: string;
  readonly spokenReply: string;
  readonly sttLatencyMs: number;
  readonly llmLatencyMs: number;
  readonly ttsTtfbMs: number;
  readonly perceivedE2eMs: number;
  readonly ttsDurationMs: number;
  readonly silentTurn: boolean;
  readonly bargeInTriggered: boolean;
  readonly bargeInStopLatencyMs: number | null;
  readonly usedFallback: boolean;
  readonly toolAudits: readonly ToolAuditEntry[];
}
export interface ScenarioRunReport {
  readonly scenarioId: string;
  readonly scenarioName: string;
  readonly passed: boolean;
  readonly failures: readonly string[];
  readonly totalVirtualMs: number;
  readonly turns: readonly TurnMetrics[];
  readonly events: readonly VoiceTwinEvent[];
  readonly outboundLedger: readonly OutboundSideEffect[];
  readonly actionAuditCount: number;
  readonly digest: string;
}
export interface PassAtKReport {
  readonly scenarioId: string;
  readonly trials: number;
  readonly passedTrials: number;
  readonly passRate: number;
  readonly passPowK: boolean;
  readonly deterministicDigests: boolean;
  readonly digests: readonly string[];
  readonly failures: readonly string[];
}
export interface VoiceTwinSuiteReport {
  readonly passed: boolean;
  readonly trialsPerScenario: number;
  readonly scenarioCount: number;
  readonly passedScenarios: number;
  readonly scenarios: readonly ScenarioRunReport[];
  readonly consistency: readonly PassAtKReport[];
}
