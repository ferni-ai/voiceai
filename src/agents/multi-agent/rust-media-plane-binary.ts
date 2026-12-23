/**
 * Zero-Copy Binary IPC Client for `ferni-media-plane --binary` (`RUST_MEDIA_PLANE`).
 *
 * Speaks the 5-byte length-prefixed binary wire protocol (`[u8 op][u32 le len][payload]`)
 * directly over raw Node.js `Buffer`s — eliminating base64 & JSON overhead on every 20 ms
 * audio frame and supporting sub-millisecond Rust hard-cut barge-in flushes.
 *
 * @module agents/multi-agent/rust-media-plane-binary
 */

import { spawn, type ChildProcess } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'RustMediaPlaneBinary' });

const OP_BEGIN_REPLY = 0x01;
const OP_PUSH_SPEECH_PCM = 0x02;
const OP_SET_OVERLAP = 0x03;
const OP_RENDER_TICK = 0x04;
const OP_PUSH_MIC_PCM = 0x05;
const OP_TRANSPORT_STATS = 0x08;
const OP_SPATIAL_RENDER = 0x09;
const OP_SHUTDOWN = 0xff;

interface BinaryFrame {
  readonly op: number;
  readonly payload: Buffer;
}

interface BinaryWaiter {
  readonly resolve: (frame: BinaryFrame) => void;
  readonly reject: (err: Error) => void;
}

interface BinaryMixTickResult {
  readonly tickUs: number;
  readonly deliveredMs: number;
  readonly queuedMs: number;
  readonly gain: number;
  readonly interruptFadeComplete: boolean;
  readonly pcm: Int16Array | null;
}

interface BinaryMicReport {
  readonly shouldYield: boolean;
  readonly burstCount: number;
  readonly totalVoicedMs: number;
  readonly rmsDb: number;
}

interface BinaryTransportStats {
  readonly framesPublished: number;
  readonly framesCleared: number;
  readonly hardCuts: number;
  readonly queuedMs: number;
}

function buildFrame(op: number, payload: Buffer): Buffer {
  const out = Buffer.allocUnsafe(5 + payload.length);
  out.writeUInt8(op, 0);
  out.writeUInt32LE(payload.length, 1);
  if (payload.length > 0) payload.copy(out, 5);
  return out;
}

function int16ToBuffer(samples: Int16Array): Buffer {
  return Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
}

/** Out-of-process zero-copy binary IPC client for `ferni-media-plane --binary`. */
export class BinaryMediaPlaneClient {
  private readonly reader: Readable;
  private readonly writer: Writable;
  private readonly child: ChildProcess | null;
  private readonly waiters: BinaryWaiter[] = [];
  private readonly buffered: BinaryFrame[] = [];
  private rxBuf: Buffer = Buffer.alloc(0);
  private closed = false;

  private constructor(reader: Readable, writer: Writable, child: ChildProcess | null) {
    this.reader = reader;
    this.writer = writer;
    this.child = child;
    this.reader.on('data', (chunk: Buffer) => this.onData(chunk));
    this.reader.on('error', (err: Error) => this.rejectAll(err));
    this.reader.on('close', () => {
      this.closed = true;
      this.rejectAll(new Error('Binary media plane closed'));
    });
  }

  /** Spawn `ferni-media-plane --binary --stdio` and await its binary READY frame. */
  static async spawnBinaryStdio(opts: {
    readonly binaryPath: string;
    readonly sampleRate?: number;
    readonly channels?: 1 | 2;
  }): Promise<{
    readonly client: BinaryMediaPlaneClient;
    readonly sampleRate: number;
    readonly channels: number;
  }> {
    const args = [
      '--binary',
      '--stdio',
      '--sample-rate',
      String(opts.sampleRate ?? 24_000),
      '--channels',
      String(opts.channels ?? 1),
    ];
    const child = spawn(opts.binaryPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    child.stderr.on('data', (d: Buffer) => {
      log.warn({ msg: d.toString('utf8').trim() }, 'ferni-media-plane binary stderr');
    });
    const client = new BinaryMediaPlaneClient(child.stdout, child.stdin, child);
    const ready = await client.nextFrame();
    const sampleRate = ready.payload.length >= 4 ? ready.payload.readUInt32LE(0) : 24_000;
    const channels = ready.payload.length >= 8 ? ready.payload.readUInt32LE(4) : 1;
    return { client, sampleRate, channels };
  }

  private onData(chunk: Buffer): void {
    this.rxBuf = this.rxBuf.length === 0 ? chunk : Buffer.concat([this.rxBuf, chunk]);
    while (this.rxBuf.length >= 5) {
      const op = this.rxBuf.readUInt8(0);
      const len = this.rxBuf.readUInt32LE(1);
      if (this.rxBuf.length < 5 + len) break;
      const payload = Buffer.from(this.rxBuf.subarray(5, 5 + len));
      this.rxBuf = this.rxBuf.subarray(5 + len);
      const frame: BinaryFrame = { op, payload };
      const waiter = this.waiters.shift();
      if (waiter) waiter.resolve(frame);
      else this.buffered.push(frame);
    }
  }

  private rejectAll(err: Error): void {
    while (this.waiters.length > 0) this.waiters.shift()?.reject(err);
  }

  private async nextFrame(): Promise<BinaryFrame> {
    const next = this.buffered.shift();
    if (next) return next;
    if (this.closed) throw new Error('Binary media plane closed');
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  private async rpc(op: number, payload: Buffer): Promise<BinaryFrame> {
    if (this.closed) throw new Error('Binary media plane closed');
    this.writer.write(buildFrame(op, payload));
    return this.nextFrame();
  }

  async beginReply(): Promise<void> {
    await this.rpc(OP_BEGIN_REPLY, Buffer.alloc(0));
  }

  async pushSpeechPcm(samples: Int16Array): Promise<number> {
    const res = await this.rpc(OP_PUSH_SPEECH_PCM, int16ToBuffer(samples));
    return res.payload.length >= 5 ? res.payload.readFloatLE(1) : 0;
  }

  /** Execute an immediate `< 20 us` Rust hard-cut flush, returning delivered speech ms. */
  async immediateHardCut(): Promise<number> {
    const res = await this.rpc(OP_SET_OVERLAP, Buffer.from([3]));
    return res.payload.length >= 5 ? res.payload.readFloatLE(1) : 0;
  }

  async renderTick(samplesPerChannel = 480, includePcm = false): Promise<BinaryMixTickResult> {
    const req = Buffer.allocUnsafe(3);
    req.writeUInt16LE(samplesPerChannel, 0);
    req.writeUInt8(includePcm ? 1 : 0, 2);
    const res = await this.rpc(OP_RENDER_TICK, req);
    const p = res.payload;
    const pcm =
      includePcm && p.length > 17
        ? new Int16Array(p.buffer.slice(p.byteOffset + 17, p.byteOffset + p.length))
        : null;
    return {
      tickUs: p.readUInt32LE(0),
      deliveredMs: p.readFloatLE(4),
      queuedMs: p.readFloatLE(8),
      gain: p.readFloatLE(12),
      interruptFadeComplete: p.readUInt8(16) === 1,
      pcm,
    };
  }

  async pushMicPcm(
    samples: Int16Array,
    agentSpeaking: boolean,
    autoCut = false
  ): Promise<BinaryMicReport> {
    const flags = (agentSpeaking ? 1 : 0) | (autoCut ? 2 : 0);
    const raw = int16ToBuffer(samples);
    const req = Buffer.allocUnsafe(1 + raw.length);
    req.writeUInt8(flags, 0);
    raw.copy(req, 1);
    const res = await this.rpc(OP_PUSH_MIC_PCM, req);
    const p = res.payload;
    return {
      shouldYield: p.readUInt8(0) === 1,
      burstCount: p.readUInt8(1),
      totalVoicedMs: p.readUInt16LE(2),
      rmsDb: p.readFloatLE(4),
    };
  }

  /** Spatialize mono PCM into interleaved binaural stereo via Rust `OP_SPATIAL_RENDER`. */
  async renderSpatialStereo(
    mono: Int16Array,
    azimuthDeg: number,
    headYawDeg = 0
  ): Promise<Int16Array> {
    const raw = int16ToBuffer(mono);
    const req = Buffer.allocUnsafe(8 + raw.length);
    req.writeFloatLE(azimuthDeg, 0);
    req.writeFloatLE(headYawDeg, 4);
    raw.copy(req, 8);
    const res = await this.rpc(OP_SPATIAL_RENDER, req);
    const p = res.payload;
    if (p.length < 2) return new Int16Array(0);
    return new Int16Array(p.buffer.slice(p.byteOffset, p.byteOffset + p.length));
  }

  /** Read direct Rust WebRTC transport queue & hard-cut counters (`OP_TRANSPORT_STATS`). */
  async getTransportStats(): Promise<BinaryTransportStats> {
    const res = await this.rpc(OP_TRANSPORT_STATS, Buffer.alloc(0));
    const p = res.payload;
    if (p.length < 28) {
      return { framesPublished: 0, framesCleared: 0, hardCuts: 0, queuedMs: 0 };
    }
    return {
      framesPublished: Number(p.readBigUInt64LE(0)),
      framesCleared: Number(p.readBigUInt64LE(8)),
      hardCuts: Number(p.readBigUInt64LE(16)),
      queuedMs: p.readFloatLE(24),
    };
  }

  async shutdown(): Promise<void> {
    if (!this.closed) {
      try {
        await this.rpc(OP_SHUTDOWN, Buffer.alloc(0));
      } catch {
        // Sidecar already closed
      }
    }
    this.close();
  }

  close(): void {
    this.closed = true;
    this.writer.end();
    if (this.child && !this.child.killed) this.child.kill('SIGTERM');
  }
}
