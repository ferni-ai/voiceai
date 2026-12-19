/**
 * Wire protocol types & helpers for `ferni-media-plane` NDJSON IPC (`RUST_MEDIA_PLANE`).
 *
 * @module agents/multi-agent/rust-media-plane-protocol
 */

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

export function encodeInt16B64(pcm: Int16Array): string {
  return Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64');
}
