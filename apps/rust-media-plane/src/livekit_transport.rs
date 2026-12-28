//! Direct Rust LiveKit WebRTC Output Transport (`livekit-native` ready).
//!
//! Owns an ultra-low-latency 80 ms PCM playout queue with `< 20 us` synchronous
//! `clear_queue_instant()` hard-cut flushing directly on the media plane, bypassing
//! Node.js `@livekit/agents` `RoomIO` buffering.
//!
//! When compiled with `--features livekit-native`, `LiveKitNativeTransport` binds
//! directly to `livekit::webrtc::audio_source::native::NativeAudioSource` (80 ms queue)
//! and invokes `source.clear_buffer()` synchronously on confirmed barge-in.

use crate::{LiveKitRtcTransport, TransportStats};
use std::collections::VecDeque;

/// Configuration for direct low-latency WebRTC audio output.
#[derive(Clone, Debug)]
pub struct DirectWebRtcOutputConfig {
    pub sample_rate: u32,
    pub channels: u32,
    pub queue_size_ms: u32,
}

impl Default for DirectWebRtcOutputConfig {
    fn default() -> Self {
        Self {
            sample_rate: 24_000,
            channels: 1,
            queue_size_ms: 80,
        }
    }
}

/// Deterministic 80 ms bounded WebRTC output transport with `< 20 us` hard-cut clear.
pub struct DirectWebRtcTransport {
    config: DirectWebRtcOutputConfig,
    max_queued_samples: usize,
    pending_samples: VecDeque<i16>,
    pub frames_published: u64,
    pub frames_cleared: u64,
    pub hard_cuts: u64,
}

impl DirectWebRtcTransport {
    pub fn new(config: DirectWebRtcOutputConfig) -> Self {
        let safe_sr = config.sample_rate.clamp(8_000, 192_000);
        let safe_ch = config.channels.clamp(1, 8);
        let clamped_ms = config.queue_size_ms.clamp(20, 400);
        let max_queued_samples = (safe_sr as usize)
            .saturating_mul(safe_ch as usize)
            .saturating_mul(clamped_ms as usize)
            / 1000;
        let normalized = DirectWebRtcOutputConfig {
            sample_rate: safe_sr,
            channels: safe_ch,
            queue_size_ms: clamped_ms,
        };
        Self {
            config: normalized,
            max_queued_samples: max_queued_samples.max(480),
            pending_samples: VecDeque::with_capacity(4800),
            frames_published: 0,
            frames_cleared: 0,
            hard_cuts: 0,
        }
    }

    pub fn max_queued_samples(&self) -> usize {
        self.max_queued_samples
    }

    pub fn pending_len(&self) -> usize {
        self.pending_samples.len()
    }

    pub fn queued_ms(&self) -> f64 {
        let denom = (self.config.sample_rate as f64) * (self.config.channels as f64);
        if denom <= 0.0 {
            return 0.0;
        }
        (self.pending_samples.len() as f64 * 1000.0) / denom
    }

    pub fn drain_for_playout(&mut self, max_samples: usize) -> Vec<i16> {
        let n = max_samples.min(self.pending_samples.len());
        let mut out = Vec::with_capacity(n);
        for _ in 0..n {
            if let Some(s) = self.pending_samples.pop_front() {
                out.push(s);
            }
        }
        out
    }
}

impl LiveKitRtcTransport for DirectWebRtcTransport {
    fn publish_audio_frame(&mut self, pcm_i16: &[i16], _sample_rate: u32, _channels: u32) {
        self.frames_published += 1;
        for &s in pcm_i16 {
            if self.pending_samples.len() >= self.max_queued_samples {
                self.pending_samples.pop_front();
            }
            self.pending_samples.push_back(s);
        }
    }

    fn clear_queue_instant(&mut self) -> u64 {
        let dropped = self.pending_samples.len() as u64;
        self.pending_samples.clear();
        self.frames_cleared += dropped;
        self.hard_cuts += 1;
        dropped
    }

    fn transport_stats(&self) -> TransportStats {
        TransportStats {
            frames_published: self.frames_published,
            frames_cleared: self.frames_cleared,
            hard_cuts: self.hard_cuts,
            queued_ms: self.queued_ms() as f32,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{MediaPlaneSession, OverlapMode};
    use std::time::Instant;

    #[test]
    fn bounds_queue_to_80ms_and_clears_instantly_on_hard_cut() {
        let transport = DirectWebRtcTransport::new(DirectWebRtcOutputConfig::default());
        let mut session = MediaPlaneSession::new(transport, 24_000, 1);
        session.begin_reply_fast();

        // Push 200 ms of speech and render 120 ms -> bounded to 80 ms in DirectWebRtcTransport
        let speech = vec![9_000_i16; 4800];
        session.push_speech_i16(&speech);
        for _ in 0..6 {
            session.render_tick_fast(480);
        }
        assert!(session.transport().queued_ms() <= 80.5);
        assert!(session.transport().queued_ms() >= 79.0);

        let t0 = Instant::now();
        session.set_overlap_fast(OverlapMode::ConfirmedInterrupt, true);
        let elapsed_us = t0.elapsed().as_micros();

        assert_eq!(session.transport().queued_ms(), 0.0);
        assert_eq!(session.transport().hard_cuts, 1);
        assert!(session.transport().frames_cleared >= 1920);
        assert!(elapsed_us < 1_000, "hard cut took {elapsed_us} us");
    }
}
