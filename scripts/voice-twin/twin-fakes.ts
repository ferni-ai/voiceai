/**
 * Deterministic in-memory fakes for LiveKit room, STT, LLM, TTS, virtual clock,
 * fault injection, and outbound ledgers (Twilio SMS/Call, Gmail, Calendar).
 * @module scripts/voice-twin/twin-fakes
 */

import type { ActionChannel } from '../../src/services/actions/action-tiers.js';
import type {
  AudioFrame,
  FaultKind,
  FaultRule,
  FaultTarget,
  HistoryMessage,
  LlmReply,
  LlmResponder,
  OutboundChannel,
  OutboundSideEffect,
  TwinConfig,
  VirtualClock,
} from './types.js';

export const DEFAULT_VIRTUAL_EPOCH_MS = 1_700_000_000_000;
export const DEFAULT_TWIN_CONFIG: TwinConfig = {
  seed: 42, sttLatencyMs: 110, sttWer: 0, llmLatencyMs: 180,
  ttsTtfbMs: 95, ttsChunkDurationMs: 140, bargeInStopLatencyMs: 35, faults: [],
};

export class DeterministicClock implements VirtualClock {
  private currentMs: number;
  constructor(startMs = DEFAULT_VIRTUAL_EPOCH_MS) { this.currentMs = startMs; }
  now(): number { return this.currentMs; }
  advance(ms: number): number {
    if (ms < 0) throw new RangeError(`Virtual clock cannot move backwards (${ms}ms)`);
    return (this.currentMs += ms);
  }
  reset(startMs = DEFAULT_VIRTUAL_EPOCH_MS): void { this.currentMs = startMs; }
}

export class SeededPrng {
  private state: number;
  constructor(seed: number) { this.state = seed >>> 0; }
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  }
}

export class TwinProviderError extends Error {
  readonly target: FaultTarget;
  readonly faultKind: FaultKind;
  readonly retryable: boolean;
  constructor(target: FaultTarget, faultKind: FaultKind, message: string) {
    super(message);
    this.name = 'TwinProviderError';
    this.target = target;
    this.faultKind = faultKind;
    this.retryable = faultKind === 'timeout' || faultKind === 'rate_limit_429';
  }
}

const PROVIDER_FAULTS: readonly FaultKind[] = ['timeout', 'rate_limit_429'];

export const findMatchingFault = (
  faults: readonly FaultRule[] | undefined,
  target: FaultTarget,
  turnIndex: number,
  kind?: FaultKind | readonly FaultKind[]
): FaultRule | undefined =>
  faults?.find(
    (r) =>
      r.target === target &&
      (r.onTurn === undefined || r.onTurn === turnIndex) &&
      (kind === undefined || (Array.isArray(kind) ? kind.includes(r.kind) : r.kind === kind))
  );

export class FakeLiveKitRoom {
  private connected = false;
  private playing = false;
  private seq = 0;
  private readonly frames: AudioFrame[] = [];
  constructor(private readonly clock: VirtualClock) {}
  connect(): void { this.connected = true; }
  disconnect(): void { this.playing = false; this.connected = false; }
  isConnected(): boolean { return this.connected; }
  isPlaying(): boolean { return this.playing; }
  getPublishedFrames(): readonly AudioFrame[] { return this.frames; }
  publishCallerFrames(durationMs: number, silent: boolean, label: string): AudioFrame[] {
    if (!this.connected) throw new Error('FakeLiveKitRoom not connected');
    const step = 20;
    const count = Math.max(1, Math.min(5, Math.ceil(durationMs / step)));
    const batch: AudioFrame[] = [];
    for (let i = 0; i < count; i++) {
      const f: AudioFrame = { sequence: ++this.seq, timestampMs: this.clock.now(), durationMs: step, sampleRateHz: 16_000, energyRms: silent ? 0.001 : 0.32, label };
      this.frames.push(f);
      batch.push(f);
      this.clock.advance(step);
    }
    if (durationMs > count * step) this.clock.advance(durationMs - count * step);
    return batch;
  }
  startTtsPlayback(): void {
    if (!this.connected) throw new Error('FakeLiveKitRoom not connected');
    this.playing = true;
  }
  stopTtsPlayback(stopLatencyMs: number): number {
    if (!this.playing) return 0;
    this.clock.advance(stopLatencyMs);
    this.playing = false;
    return stopLatencyMs;
  }
}

export class FakeSttEngine {
  constructor(private readonly clock: VirtualClock, private readonly config: TwinConfig, private readonly prng: SeededPrng) {}
  transcribe(turnIndex: number, callerText: string, silent: boolean) {
    const f = findMatchingFault(this.config.faults, 'stt', turnIndex, PROVIDER_FAULTS);
    if (f) {
      this.clock.advance(f.delayMs ?? this.config.sttLatencyMs);
      throw new TwinProviderError('stt', f.kind, f.message ?? `STT ${f.kind}`);
    }
    this.clock.advance(this.config.sttLatencyMs);
    if (silent || !callerText.trim()) return { text: '', confidence: 0, latencyMs: this.config.sttLatencyMs, werApplied: 0 };
    if (this.config.sttWer <= 0) return { text: callerText.trim(), confidence: 0.98, latencyMs: this.config.sttLatencyMs, werApplied: 0 };
    const words = callerText.trim().split(/\s+/);
    let mutated = 0;
    const text = words.map((w) => (this.prng.next() < this.config.sttWer ? ((mutated += 1), `${w}_uh`) : w)).join(' ');
    const werApplied = words.length > 0 ? mutated / words.length : 0;
    return { text, confidence: Math.max(0.5, Number((0.98 - werApplied * 0.4).toFixed(3))), latencyMs: this.config.sttLatencyMs, werApplied };
  }
}

export class FakeLlmEngine {
  constructor(private readonly clock: VirtualClock, private readonly config: TwinConfig, private readonly responder: LlmResponder) {}
  generate(input: { readonly turnIndex: number; readonly transcript: string; readonly history: readonly HistoryMessage[]; readonly pendingActionCount: number }): { readonly reply: LlmReply; readonly latencyMs: number } {
    const f = findMatchingFault(this.config.faults, 'llm', input.turnIndex, PROVIDER_FAULTS);
    if (f) {
      this.clock.advance(f.delayMs ?? this.config.llmLatencyMs);
      throw new TwinProviderError('llm', f.kind, f.message ?? `LLM ${f.kind}`);
    }
    this.clock.advance(this.config.llmLatencyMs);
    return { reply: this.responder(input), latencyMs: this.config.llmLatencyMs };
  }
}

export class FakeTtsEngine {
  constructor(private readonly clock: VirtualClock, private readonly config: TwinConfig) {}
  synthesize(turnIndex: number, text: string, room: FakeLiveKitRoom, bargeInAfterMs?: number) {
    const f = findMatchingFault(this.config.faults, 'tts', turnIndex, PROVIDER_FAULTS);
    if (f) {
      this.clock.advance(f.delayMs ?? this.config.ttsTtfbMs);
      throw new TwinProviderError('tts', f.kind, f.message ?? `TTS ${f.kind}`);
    }
    this.clock.advance(this.config.ttsTtfbMs);
    room.startTtsPlayback();
    const words = text.trim().split(/\s+/).filter(Boolean);
    const chunks: { chunkIndex: number; text: string; durationMs: number; timestampMs: number }[] = [];
    let elapsed = 0;
    let interrupted = false;
    for (let i = 0, idx = 0; i < words.length; i += 4, idx++) {
      if (bargeInAfterMs !== undefined && elapsed >= bargeInAfterMs) { interrupted = true; break; }
      const rem = bargeInAfterMs !== undefined ? bargeInAfterMs - elapsed : this.config.ttsChunkDurationMs;
      const durationMs = Math.min(this.config.ttsChunkDurationMs, Math.max(20, rem));
      chunks.push({ chunkIndex: idx, text: words.slice(i, i + 4).join(' '), durationMs, timestampMs: this.clock.now() });
      this.clock.advance(durationMs);
      elapsed += durationMs;
      if (bargeInAfterMs !== undefined && elapsed >= bargeInAfterMs) { interrupted = true; break; }
    }
    const stopLatencyMs = room.stopTtsPlayback(interrupted ? this.config.bargeInStopLatencyMs : 0);
    return { chunks, ttfbMs: this.config.ttsTtfbMs, totalDurationMs: elapsed, interrupted, stopLatencyMs, spokenText: chunks.map((c) => c.text).join(' ') };
  }
}

const OUTBOUND_MAP: Partial<Record<ActionChannel, OutboundChannel>> = {
  sms: 'twilio_sms', outbound_call: 'twilio_call', email: 'gmail', calendar: 'calendar',
};
export const mapActionChannelToOutbound = (channel: ActionChannel): OutboundChannel | null =>
  OUTBOUND_MAP[channel] ?? null;

export class FakeOutboundLedger {
  private readonly entries: OutboundSideEffect[] = [];
  constructor(private readonly clock: VirtualClock) {}
  record(channel: OutboundChannel, turnIndex: number, payload: Readonly<Record<string, unknown>>, summary: string): OutboundSideEffect {
    const raw = payload.to ?? payload.recipient ?? payload.attendee ?? 'unknown';
    const entry: OutboundSideEffect = {
      id: `fx_${channel}_${String(this.entries.length + 1).padStart(3, '0')}`,
      channel, timestampMs: this.clock.now(), turnIndex,
      recipient: typeof raw === 'string' ? raw : String(raw), summary, payload,
    };
    this.entries.push(entry);
    return entry;
  }
  getAll(): readonly OutboundSideEffect[] { return this.entries; }
}
