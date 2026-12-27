/**
 * One audio input for the agent session that carries every person on the call.
 *
 * The session has a single STT stream. On a three-way call each human has their
 * own track, so this input mixes them: the owner's track is the clock. On every
 * owner frame it takes the oldest queued frame from each guest (silence if there
 * is none), sums them, notes each person's level in the talker ledger, and emits
 * the mixed frame. A guest is never waited on, so a slow or broken phone leg can
 * never delay or stop the owner's audio.
 *
 * Tracks must already be in the mix format (16 kHz mono, 10 ms frames); the
 * caller reads each one with `AudioStream` and its own noise cancellation.
 */
import { voice } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import {
  ReadableStream,
  type ReadableStreamDefaultController,
  type ReadableStreamDefaultReader,
} from 'node:stream/web';
import { createLogger } from '../../utils/safe-logger.js';
import { frameRms, mixFrames } from './audio-mix.js';
import { createRustGroupMixer, type RustGroupMixerHandle } from './rust-group-mixer.js';
import type { TalkerLedger } from './talker-ledger.js';

const log = createLogger({ module: 'RoomMixInput' });

export const MIX_SAMPLE_RATE = 16_000;
/** 10 ms at 16 kHz mono. */
const MIX_SAMPLES_PER_FRAME = 160;
/** A guest's frames waiting for the next owner frame: 50 ms. When full, the oldest is dropped. */
const GUEST_QUEUE_FRAMES = 5;

/**
 * The clock the mix stamps ledger notes with: monotonic milliseconds. Anything
 * that asks the ledger about a window (STT turn labelling) must read this clock.
 */
export function mixClock(): number {
  return performance.now();
}

function isMixFormat(frame: AudioFrame): boolean {
  return (
    frame.sampleRate === MIX_SAMPLE_RATE &&
    frame.channels === 1 &&
    frame.samplesPerChannel === MIX_SAMPLES_PER_FRAME
  );
}

function sameFormat(a: AudioFrame, b: AudioFrame): boolean {
  return (
    a.sampleRate === b.sampleRate &&
    a.channels === b.channels &&
    a.samplesPerChannel === b.samplesPerChannel &&
    a.data.length === b.data.length
  );
}

function formatOf(frame: AudioFrame): {
  sampleRate: number;
  channels: number;
  samplesPerChannel: number;
} {
  return {
    sampleRate: frame.sampleRate,
    channels: frame.channels,
    samplesPerChannel: frame.samplesPerChannel,
  };
}

interface Track {
  reader: ReadableStreamDefaultReader<AudioFrame>;
  /** Guest frames not yet mixed, oldest first. Unused for the owner. */
  queue: AudioFrame[];
  warnedFormat: boolean;
}

export class RoomMixInput extends voice.AudioInput {
  /** The caller whose call this is; their track is the mix clock. Always `ledger.owner`. */
  private readonly owner: string;
  private readonly rustMixer: RustGroupMixerHandle | null;
  private readonly tracks = new Map<string, Track>();
  private readonly mixed: ReadableStreamDefaultController<AudioFrame>;
  private attached = true;
  private closed = false;
  private warnedOwnerFormat = false;

  constructor(private readonly ledger: TalkerLedger) {
    super();
    this.owner = ledger.owner;
    this.rustMixer = createRustGroupMixer(this.owner);
    let controller: ReadableStreamDefaultController<AudioFrame> | undefined;
    const mixedStream = new ReadableStream<AudioFrame>({
      start: (c) => {
        controller = c;
      },
    });
    if (!controller) throw new Error('RoomMixInput: mixed stream did not start');
    this.mixed = controller;
    this.multiStream.addInputStream(mixedStream);
  }

  /** People other than the owner whose tracks are in the mix. */
  get guests(): string[] {
    return [...this.tracks.keys()].filter((identity) => identity !== this.owner);
  }

  /** True when zero-copy Rust `NativeGroupMixer` is backing frame mixing & adaptive VAD. */
  get isUsingRust(): boolean {
    return this.rustMixer !== null;
  }

  /** Unambiguous dominant speaker in `[fromMs, toMs)`, using Rust adaptive VAD when active. */
  dominantSpeaker(fromMs: number, toMs: number): string | null {
    return this.rustMixer
      ? this.rustMixer.dominantSpeaker(fromMs, toMs)
      : this.ledger.dominant(fromMs, toMs);
  }

  /**
   * Adds a person's frames to the mix. The owner's frames drive the mix; anyone
   * else's are queued. Adding an identity that is already in the mix replaces
   * its track (an owner reconnecting, say).
   */
  addTrack(identity: string, frames: ReadableStream<AudioFrame>): void {
    if (this.closed) {
      log.warn({ role: this.roleOf(identity) }, 'Room mix is closed, track not added');
      return;
    }
    this.removeTrack(identity);
    const track: Track = { reader: frames.getReader(), queue: [], warnedFormat: false };
    this.tracks.set(identity, track);
    void this.readTrack(identity, track);
  }

  /** Takes a person out of the mix and stops reading their track. */
  removeTrack(identity: string): void {
    const track = this.tracks.get(identity);
    if (!track) return;
    this.tracks.delete(identity);
    track.reader.cancel().catch((error: unknown) => {
      const role = this.roleOf(identity);
      log.warn({ role, error: String(error) }, 'Room mix could not cancel a removed track');
    });
  }

  override setAttached(attached: boolean): void {
    this.attached = attached;
  }

  override async close(): Promise<void> {
    if (!this.closed) {
      this.closed = true;
      for (const identity of [...this.tracks.keys()]) this.removeTrack(identity);
      this.mixed.close();
    }
    await super.close();
  }

  /** Who a track is in logs: the role, never the identity (the owner's is their uid). */
  private roleOf(identity: string): 'owner' | 'guest' {
    return identity === this.owner ? 'owner' : 'guest';
  }

  private async readTrack(identity: string, track: Track): Promise<void> {
    try {
      for (;;) {
        // eslint-disable-next-line no-await-in-loop -- a track's frames are read one at a time, in order
        const { done, value } = await track.reader.read();
        if (done || this.tracks.get(identity) !== track) return;
        if (identity === this.owner) this.mixOn(value);
        else this.queueGuestFrame(track, value);
      }
    } catch (error) {
      if (this.tracks.get(identity) === track) {
        const role = this.roleOf(identity);
        log.warn({ role, error: String(error) }, 'Room mix track failed, treating it as ended');
      }
    } finally {
      // A track that ends is gone from the mix: from now on that person is silence.
      if (this.tracks.get(identity) === track) this.tracks.delete(identity);
    }
  }

  private queueGuestFrame(track: Track, frame: AudioFrame): void {
    track.queue.push(frame);
    if (track.queue.length > GUEST_QUEUE_FRAMES) track.queue.shift();
  }

  private mixOn(ownerFrame: AudioFrame): void {
    if (!this.warnedOwnerFormat && !isMixFormat(ownerFrame)) {
      this.warnedOwnerFormat = true;
      log.warn(
        {
          owner: formatOf(ownerFrame),
          expected: {
            sampleRate: MIX_SAMPLE_RATE,
            channels: 1,
            samplesPerChannel: MIX_SAMPLES_PER_FRAME,
          },
        },
        'Room mix owner frame is not 16 kHz mono 10 ms; mixing it anyway'
      );
    }
    const atMs = mixClock();
    const guestIds: string[] = [];
    const guestPcms: Int16Array[] = [];
    const guestNotes: Array<{ id: string; rms: number }> = [];
    for (const [identity, track] of this.tracks) {
      if (identity === this.owner) continue;
      const frame = track.queue.shift();
      const fits = frame !== undefined && sameFormat(frame, ownerFrame);
      if (frame && !fits && !track.warnedFormat) {
        track.warnedFormat = true;
        log.warn(
          { role: 'guest', guest: formatOf(frame), owner: formatOf(ownerFrame) },
          'Room mix guest frame format differs from the owner, mixing it as silence'
        );
      }
      if (fits) {
        guestIds.push(identity);
        guestPcms.push(frame.data);
        guestNotes.push({ id: identity, rms: frameRms(frame.data) });
      } else {
        guestNotes.push({ id: identity, rms: 0 });
      }
    }
    let mixedPcm: Int16Array;
    if (this.rustMixer) {
      const { mixedPcm: rustMixed, ownerRms } = this.rustMixer.mixFrame(
        ownerFrame.data,
        guestIds,
        guestPcms,
        atMs
      );
      mixedPcm = rustMixed;
      this.ledger.note(this.owner, atMs, ownerRms);
      for (const g of guestNotes) this.ledger.note(g.id, atMs, g.rms);
    } else {
      this.ledger.note(this.owner, atMs, frameRms(ownerFrame.data));
      for (const g of guestNotes) this.ledger.note(g.id, atMs, g.rms);
      mixedPcm = mixFrames([ownerFrame.data, ...guestPcms]);
    }
    if (!this.attached || this.closed) return;
    this.mixed.enqueue(
      new AudioFrame(
        mixedPcm,
        ownerFrame.sampleRate,
        ownerFrame.channels,
        ownerFrame.samplesPerChannel
      )
    );
  }
}
