/**
 * Node.js Unix Domain Socket Client for the Native Rust LiveKit Media Plane Sidecar
 * (`RUST_MEDIA_PLANE`, off by default).
 *
 * Connects to `apps/rust-media-plane` (`ferni-media-plane`) over a local Unix Domain Socket
 * using NDJSON control/event frames so the Node.js brain (LLM, memory, personas, tools)
 * stays completely decoupled from deterministic 20 ms real-time audio scheduling, 50 Hz VAP,
 * speaker verification, and 4-layer duplex mixing.
 *
 * @module agents/multi-agent/rust-media-plane-client
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createConnection, type Socket } from 'node:net';
import type { Readable, Writable } from 'node:stream';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'RustMediaPlaneClient' });

export function rustMediaPlaneOn(env: Env = process.env): boolean {
  return flagOn('RUST_MEDIA_PLANE', env);
}

export interface MediaPlaneMicReport {
  readonly event: 'mic_report';
  readonly tick_us: number;
  readonly p_shift: number;
  readonly p_hold: number;
  readonly p_backchannel: number;
  readonly p_interrupt: number;
  readonly speculative_trigger: boolean;
  readonly backchannel_trigger: boolean;
  readonly primary_speaker_score: number;
  readonly is_secondary_speaker: boolean;
  readonly speaker_enrolled: boolean;
}

export interface MediaPlaneMixTick {
  readonly event: 'mix_tick';
  readonly tick_us: number;
  readonly delivered_speech_ms: number;
  readonly queued_speech_ms: number;
  readonly speech_gain: number;
  readonly interrupt_fade_complete: boolean;
  readonly overlap_state: string;
  readonly pcm_b64: string | null;
}

export interface MediaPlaneEotDecision {
  readonly event: 'eot_decision';
  readonly probability: number;
  readonly threshold: number;
  readonly end_turn: boolean;
  readonly recommended_wait_ms: number;
  readonly source: string;
  readonly reason: string;
}

export interface MediaPlaneLiveKitStatus {
  readonly event: 'live_kit_status';
  readonly connected: boolean;
  readonly transport: string;
  readonly room: string;
}

export type MediaPlaneEventMessage =
  | {
      readonly event: 'ready';
      readonly version: string;
      readonly sample_rate: number;
      readonly channels: number;
    }
  | { readonly event: 'pong'; readonly uptime_ms: number }
  | { readonly event: 'ack'; readonly cmd: string }
  | MediaPlaneMicReport
  | MediaPlaneMixTick
  | MediaPlaneEotDecision
  | MediaPlaneLiveKitStatus
  | { readonly event: 'error'; readonly message: string };

interface PendingWaiter {
  readonly resolve: (ev: MediaPlaneEventMessage) => void;
  readonly reject: (err: Error) => void;
}

function encodeInt16B64(pcm: Int16Array): string {
  return Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64');
}

async function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitForSocketFile(socketPath: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const poll = async (): Promise<void> => {
    if (existsSync(socketPath)) return Promise.resolve();
    if (Date.now() >= deadline) {
      return Promise.reject(
        new Error(`Rust media plane socket did not appear at ${socketPath} within ${timeoutMs}ms`)
      );
    }
    return delay(15).then(poll);
  };
  return poll();
}

export class RustMediaPlaneClient {
  private readonly reader: Readable;
  private readonly writer: Writable;
  private readonly child: ChildProcess | null;
  private readonly waiters: PendingWaiter[] = [];
  private readonly bufferedEvents: MediaPlaneEventMessage[] = [];
  private lineBuffer = '';
  private closed = false;

  private constructor(reader: Readable, writer: Writable, child: ChildProcess | null) {
    this.reader = reader;
    this.writer = writer;
    this.child = child;
    this.reader.on('data', (chunk: Buffer) => this.onData(chunk));
    this.reader.on('error', (err: Error) => this.rejectAll(err));
    this.reader.on('close', () => {
      this.closed = true;
      this.rejectAll(new Error('Rust media plane transport closed'));
    });
  }

  /** Spawn `ferni-media-plane --stdio` over zero-file NDJSON pipes (works everywhere). */
  static async spawnStdio(opts: {
    readonly binaryPath: string;
    readonly sampleRate?: number;
    readonly channels?: 1 | 2;
  }): Promise<{ readonly client: RustMediaPlaneClient; readonly ready: MediaPlaneEventMessage }> {
    const args = [
      '--stdio',
      '--sample-rate',
      String(opts.sampleRate ?? 24_000),
      '--channels',
      String(opts.channels ?? 1),
    ];
    const child = spawn(opts.binaryPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    child.stderr.on('data', (d: Buffer) => {
      log.warn({ msg: d.toString('utf8').trim() }, 'ferni-media-plane stderr');
    });
    const client = new RustMediaPlaneClient(child.stdout, child.stdin, child);
    const ready = await client.nextEvent();
    return { client, ready };
  }

  /** Spawn the standalone `ferni-media-plane` Rust binary and connect over Unix Domain Socket. */
  static async spawnAndConnect(opts: {
    readonly binaryPath: string;
    readonly socketPath: string;
    readonly sampleRate?: number;
    readonly channels?: 1 | 2;
    readonly startupTimeoutMs?: number;
  }): Promise<{ readonly client: RustMediaPlaneClient; readonly ready: MediaPlaneEventMessage }> {
    const args = [
      '--socket',
      opts.socketPath,
      '--sample-rate',
      String(opts.sampleRate ?? 24_000),
      '--channels',
      String(opts.channels ?? 1),
    ];
    const child = spawn(opts.binaryPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    child.stderr?.on('data', (d: Buffer) => {
      log.warn({ msg: d.toString('utf8').trim() }, 'ferni-media-plane stderr');
    });

    await waitForSocketFile(opts.socketPath, opts.startupTimeoutMs ?? 3000);
    const socket = await new Promise<Socket>((resolve, reject) => {
      const s = createConnection(opts.socketPath);
      s.once('connect', () => resolve(s));
      s.once('error', reject);
    });

    const client = new RustMediaPlaneClient(socket, socket, child);
    const ready = await client.nextEvent();
    return { client, ready };
  }

  private onData(chunk: Buffer): void {
    this.lineBuffer += chunk.toString('utf8');
    let nl = this.lineBuffer.indexOf('\n');
    while (nl !== -1) {
      const raw = this.lineBuffer.slice(0, nl).trim();
      this.lineBuffer = this.lineBuffer.slice(nl + 1);
      if (raw.length > 0) {
        try {
          const ev = JSON.parse(raw) as MediaPlaneEventMessage;
          const waiter = this.waiters.shift();
          if (waiter) waiter.resolve(ev);
          else this.bufferedEvents.push(ev);
        } catch (err) {
          log.warn({ error: String(err) }, 'Malformed JSON from Rust media plane');
        }
      }
      nl = this.lineBuffer.indexOf('\n');
    }
  }

  private rejectAll(err: Error): void {
    while (this.waiters.length > 0) {
      this.waiters.shift()?.reject(err);
    }
  }

  private async nextEvent(): Promise<MediaPlaneEventMessage> {
    const queued = this.bufferedEvents.shift();
    if (queued) return Promise.resolve(queued);
    if (this.closed) return Promise.reject(new Error('Rust media plane socket is closed'));
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  private async request(payload: Record<string, unknown>): Promise<MediaPlaneEventMessage> {
    if (this.closed) throw new Error('Rust media plane transport is closed');
    this.writer.write(`${JSON.stringify(payload)}\n`);
    return this.nextEvent();
  }

  async ping(): Promise<MediaPlaneEventMessage> {
    return this.request({ cmd: 'ping' });
  }

  async beginReply(): Promise<MediaPlaneEventMessage> {
    return this.request({ cmd: 'begin_reply' });
  }

  async pushSpeechPcm(pcm: Int16Array): Promise<MediaPlaneEventMessage> {
    return this.request({ cmd: 'push_speech_pcm', pcm_b64: encodeInt16B64(pcm) });
  }

  async setOverlapState(
    state: 'clear' | 'uncertain_overlap' | 'confirmed_interrupt'
  ): Promise<MediaPlaneEventMessage> {
    return this.request({ cmd: 'set_overlap_state', state });
  }

  async sendClientTelemetry(telemetry: {
    readonly webrtcRttMs?: number;
    readonly jitterMs?: number;
    readonly headGesture?: string;
  }): Promise<MediaPlaneEventMessage> {
    return this.request({
      cmd: 'client_telemetry',
      webrtc_rtt_ms: telemetry.webrtcRttMs,
      jitter_ms: telemetry.jitterMs,
      head_gesture: telemetry.headGesture,
    });
  }

  async pushMicPcm(
    pcm: Int16Array,
    hints: {
      readonly terminalF0SlopeHzPerS?: number;
      readonly energyTrendDbPerS?: number;
      readonly finalSyllableLengthening?: number;
      readonly hasTrailingInhale?: boolean;
    } = {}
  ): Promise<MediaPlaneMicReport> {
    const ev = await this.request({
      cmd: 'push_mic_pcm',
      pcm_b64: encodeInt16B64(pcm),
      terminal_f0_slope_hz_per_s: hints.terminalF0SlopeHzPerS,
      energy_trend_db_per_s: hints.energyTrendDbPerS,
      final_syllable_lengthening: hints.finalSyllableLengthening,
      has_trailing_inhale: hints.hasTrailingInhale,
    });
    return ev as MediaPlaneMicReport;
  }

  async renderTick(samplesPerChannel = 480, includePcm = false): Promise<MediaPlaneMixTick> {
    const ev = await this.request({
      cmd: 'render_tick',
      samples_per_channel: samplesPerChannel,
      include_pcm: includePcm,
    });
    return ev as MediaPlaneMixTick;
  }

  async connectLiveKit(
    url: string,
    room: string,
    identity: string
  ): Promise<MediaPlaneLiveKitStatus> {
    const ev = await this.request({ cmd: 'connect_live_kit', url, room, identity });
    return ev as MediaPlaneLiveKitStatus;
  }

  /** Synchronously tear down pipes and terminate any spawned sidecar process. */
  close(): void {
    this.closed = true;
    this.writer.end();
    this.reader.destroy();
    this.child?.kill();
  }

  async shutdown(): Promise<void> {
    try {
      if (!this.closed) {
        await this.request({ cmd: 'shutdown' });
      }
    } catch {
      // Already closed
    } finally {
      this.close();
    }
  }
}
