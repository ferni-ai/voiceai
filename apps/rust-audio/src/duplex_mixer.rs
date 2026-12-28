//! Deterministic 4-Layer Real-Time Duplex Audio Mixer & Duck-Then-Yield Controller.
//!
//! Feeds LiveKit's `AudioSource` with sample-accurate 10-20 ms Float32-mixed frames:
//! - **Layer 1 (Room Air / Micro-Presence)**: subtle band-limited -58 dBFS natural room
//!   tone when the line is active so WebRTC never drops to digital zero and triggers
//!   jarring comfort-noise pumping between turns.
//! - **Layer 2 (Reflexive Nonverbals & Backchannels)**: plays breaths, sighs, and
//!   recorded backchannels concurrently without tearing down or colliding with speech.
//! - **Layer 3 (Primary TTS Speech + Duck-Then-Yield Barge-In Physics)**:
//!   - `Clear`: unity gain (smooth 40 ms swell back if coming from uncertain overlap)
//!   - `UncertainOverlap`: smooth 40 ms duck to -8 dB so Ferni yields politely while
//!     waiting to see if the caller only said "mm-hmm" — zero stutter on swell-back!
//!   - `ConfirmedInterrupt`: smooth 40 ms raised-cosine fade-out to zero (no click/cliff),
//!     then flushes unplayed speech and reports exact `delivered_speech_ms` so the
//!     DeliveredBoundaryLedger truncates history to the exact syllable heard.
//! - **Layer 4 (Music / Ambient Bed)**: envelope-follower sidechain ducking (60 ms attack,
//!   400 ms release) driven directly by speech + caller mic RMS.
//! - **Optional Stereo Spatialization (`channels == 2`)**: smooth constant-power ILD pan
//!   (`-1.0` left .. `+1.0` right) for multi-persona / roundtable calls.

use crate::nonverbal::{render_nonverbal_at, NonverbalKind};
use napi::bindgen_prelude::*;
use napi_derive::napi;
use std::collections::VecDeque;
use std::f32::consts::FRAC_PI_2;

/// Overlap / barge-in state driving speech gain envelope.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OverlapState {
    Clear,
    UncertainOverlap,
    ConfirmedInterrupt,
}

impl OverlapState {
    pub fn parse(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "uncertain_overlap" | "uncertain" | "duck" => Self::UncertainOverlap,
            "confirmed_interrupt" | "interrupt" | "yield" => Self::ConfirmedInterrupt,
            _ => Self::Clear,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Clear => "clear",
            Self::UncertainOverlap => "uncertain_overlap",
            Self::ConfirmedInterrupt => "confirmed_interrupt",
        }
    }
}

#[derive(Clone, Debug)]
pub struct DuplexMixerConfig {
    pub sample_rate: u32,
    /// 1 = mono, 2 = stereo (enables spatial panning)
    pub channels: u32,
    /// Enable -58 dBFS micro-presence room air
    pub room_air_enabled: bool,
    /// Room air gain linear (default ~0.00126 ~ -58 dBFS)
    pub room_air_gain: f32,
    /// Ducking attenuation during UncertainOverlap (default 0.398 ~ -8 dB)
    pub uncertain_duck_gain: f32,
    /// Ramp time for ducking / swell-back / interrupt fade-out in ms (default 40 ms)
    pub ramp_ms: f32,
    /// Music target gain when speech or caller is active (default 0.22 ~ -13 dB)
    pub music_duck_gain: f32,
}

impl Default for DuplexMixerConfig {
    fn default() -> Self {
        Self {
            sample_rate: 24_000,
            channels: 1,
            room_air_enabled: true,
            room_air_gain: 0.00126, // ~ -58 dBFS
            uncertain_duck_gain: 0.398, // ~ -8 dB
            ramp_ms: 40.0,
            music_duck_gain: 0.22,
        }
    }
}

#[derive(Clone, Debug)]
pub struct RenderedMixFrame {
    pub pcm: Vec<i16>,
    pub channels: u32,
    pub sample_rate: u32,
    /// Cumulative speech milliseconds actually rendered at audible gain for current reply
    pub delivered_speech_ms: f64,
    /// Remaining queued speech milliseconds waiting in buffer
    pub queued_speech_ms: f64,
    /// Current speech gain (0..1)
    pub speech_gain: f32,
    /// Current music sidechain gain (0..1)
    pub music_gain: f32,
    /// True once a confirmed interrupt fade-out has completed and flushed speech
    pub interrupt_fade_complete: bool,
    /// Current overlap state name
    pub overlap_state: OverlapState,
}

pub struct DuplexMixer {
    config: DuplexMixerConfig,
    speech_queue: VecDeque<f32>,
    overlay_queue: VecDeque<f32>,
    music_queue: VecDeque<f32>,

    overlap_state: OverlapState,
    speech_gain: f32,
    /// Linear entrainment gain trim applied to primary speech (from VocalEntrainer)
    entrainment_gain: f32,
    /// Stereo pan (-1.0 left .. +1.0 right)
    pan: f32,

    /// Sidechain music ducking envelope
    music_gain: f32,
    caller_activity: f32,

    /// Room-air pink-ish noise state (1-pole LPF on deterministic LCG)
    air_rng: u32,
    air_lp: f32,

    /// Delivered speech tracking for current reply
    delivered_speech_samples: u64,
    interrupt_fade_complete: bool,
    seed_counter: u32,
}

impl DuplexMixer {
    pub fn new(mut config: DuplexMixerConfig) -> Self {
        config.sample_rate = config.sample_rate.clamp(8_000, 48_000);
        config.channels = if config.channels >= 2 { 2 } else { 1 };
        config.ramp_ms = config.ramp_ms.clamp(5.0, 200.0);
        config.uncertain_duck_gain = config.uncertain_duck_gain.clamp(0.05, 0.95);
        Self {
            config,
            speech_queue: VecDeque::with_capacity(48_000),
            overlay_queue: VecDeque::with_capacity(24_000),
            music_queue: VecDeque::with_capacity(48_000),
            overlap_state: OverlapState::Clear,
            speech_gain: 1.0,
            entrainment_gain: 1.0,
            pan: 0.0,
            music_gain: 1.0,
            caller_activity: 0.0,
            air_rng: 0x9E37_79B9,
            air_lp: 0.0,
            delivered_speech_samples: 0,
            interrupt_fade_complete: false,
            seed_counter: 0x5EED_1234,
        }
    }

    pub fn begin_reply(&mut self) {
        self.speech_queue.clear();
        self.delivered_speech_samples = 0;
        self.overlap_state = OverlapState::Clear;
        self.speech_gain = 1.0;
        self.interrupt_fade_complete = false;
    }

    pub fn push_speech_i16(&mut self, samples: &[i16]) {
        if self.overlap_state == OverlapState::ConfirmedInterrupt {
            // Drop late TTS chunks after confirmed interrupt until begin_reply()
            return;
        }
        for &s in samples {
            self.speech_queue.push_back(s as f32 / 32768.0);
        }
    }

    pub fn push_overlay_i16(&mut self, samples: &[i16]) {
        for &s in samples {
            self.overlay_queue.push_back(s as f32 / 32768.0);
        }
    }

    /// Synthesize and queue a breath or sigh directly on Layer 2 (overlay) without stopping speech.
    pub fn trigger_nonverbal_overlay(
        &mut self,
        kind: &str,
        duration_ms: f64,
        intensity: f32,
        speaker_f0_hz: Option<f32>,
    ) -> bool {
        let Some(k) = NonverbalKind::parse(kind) else {
            return false;
        };
        self.seed_counter = self.seed_counter.wrapping_add(1);
        let pcm = render_nonverbal_at(
            k,
            duration_ms,
            intensity,
            self.seed_counter,
            self.config.sample_rate,
            speaker_f0_hz,
        );
        for s in pcm {
            self.overlay_queue.push_back(s);
        }
        true
    }

    pub fn push_music_i16(&mut self, samples: &[i16]) {
        for &s in samples {
            self.music_queue.push_back(s as f32 / 32768.0);
        }
    }

    pub fn set_overlap_state(&mut self, state: OverlapState) {
        self.overlap_state = state;
        if state != OverlapState::ConfirmedInterrupt {
            self.interrupt_fade_complete = false;
        }
    }

    /// Feed caller mic RMS (0..1) so music ducks smoothly whenever the caller speaks too.
    pub fn set_caller_activity(&mut self, rms: f32) {
        if rms.is_finite() {
            self.caller_activity = rms.clamp(0.0, 1.0);
        }
    }

    /// Set bounded entrainment loudness trim in dB (clamped to [-6, +3] dB).
    pub fn set_entrainment_gain_db(&mut self, gain_db: f32) {
        if gain_db.is_finite() {
            let clamped = gain_db.clamp(-6.0, 3.0);
            self.entrainment_gain = 10.0f32.powf(clamped / 20.0);
        }
    }

    /// Set stereo spatial pan (-1.0 full left .. 0.0 center .. +1.0 full right).
    pub fn set_pan(&mut self, pan: f32) {
        if pan.is_finite() {
            self.pan = pan.clamp(-1.0, 1.0);
        }
    }

    pub fn set_room_air_enabled(&mut self, enabled: bool) {
        self.config.room_air_enabled = enabled;
    }

    pub fn delivered_speech_ms(&self) -> f64 {
        (self.delivered_speech_samples as f64 * 1000.0) / self.config.sample_rate as f64
    }

    pub fn queued_speech_ms(&self) -> f64 {
        (self.speech_queue.len() as f64 * 1000.0) / self.config.sample_rate as f64
    }

    #[inline]
    fn next_room_air(&mut self) -> f32 {
        if !self.config.room_air_enabled {
            return 0.0;
        }
        self.air_rng = self
            .air_rng
            .wrapping_mul(1664525)
            .wrapping_add(1013904223);
        let white = ((self.air_rng >> 8) as f32 / (1u32 << 24) as f32) * 2.0 - 1.0;
        // Gentle low-pass around ~1.2 kHz for warm, natural room air (not harsh hiss)
        self.air_lp = 0.86 * self.air_lp + 0.14 * white;
        self.air_lp * self.config.room_air_gain
    }

    /// Render the next `samples_per_channel` (e.g. 480 for 20 ms @ 24 kHz) mixed frame.
    pub fn render_frame(&mut self, samples_per_channel: usize) -> RenderedMixFrame {
        let n = samples_per_channel.clamp(1, 4800);
        let ch = self.config.channels as usize;
        let mut out = Vec::with_capacity(n * ch);

        let ramp_samples =
            ((self.config.ramp_ms * self.config.sample_rate as f32) / 1000.0).max(1.0);
        let gain_step = 1.0 / ramp_samples;

        // Sidechain music ducking time constants: 60 ms attack, 400 ms release
        let attack_coeff = 1.0 - (-1.0 / (0.060 * self.config.sample_rate as f32)).exp();
        let release_coeff = 1.0 - (-1.0 / (0.400 * self.config.sample_rate as f32)).exp();

        // Constant-power stereo pan law
        let angle = (self.pan + 1.0) * 0.5 * FRAC_PI_2;
        let pan_l = angle.cos();
        let pan_r = angle.sin();

        let target_speech_gain = match self.overlap_state {
            OverlapState::Clear => 1.0,
            OverlapState::UncertainOverlap => self.config.uncertain_duck_gain,
            OverlapState::ConfirmedInterrupt => 0.0,
        };

        for _ in 0..n {
            // Smoothly ramp speech gain toward target (zero clicks!)
            if self.speech_gain < target_speech_gain {
                self.speech_gain = (self.speech_gain + gain_step).min(target_speech_gain);
            } else if self.speech_gain > target_speech_gain {
                self.speech_gain = (self.speech_gain - gain_step).max(target_speech_gain);
            }

            // Pull primary speech sample
            let speech_raw = self.speech_queue.pop_front();
            let speech_active = speech_raw.is_some() && self.speech_gain > 0.02;
            let speech_sample = match speech_raw {
                Some(s) => {
                    if self.speech_gain > 0.05 {
                        self.delivered_speech_samples += 1;
                    }
                    s * self.speech_gain * self.entrainment_gain
                }
                None => 0.0,
            };

            // If confirmed interrupt reached zero gain, flush remaining unplayed speech cleanly
            if self.overlap_state == OverlapState::ConfirmedInterrupt && self.speech_gain <= 1e-4 {
                if !self.speech_queue.is_empty() {
                    self.speech_queue.clear();
                }
                self.interrupt_fade_complete = true;
            }

            // Layer 2: Reflexive nonverbal / backchannel overlay
            let overlay_sample = self.overlay_queue.pop_front().unwrap_or(0.0);

            // Layer 4: Music with envelope-follower sidechain ducking
            let voice_env = speech_sample.abs().max(overlay_sample.abs()).max(self.caller_activity);
            let duck_target = if speech_active || voice_env > 0.025 {
                self.config.music_duck_gain
            } else {
                1.0
            };
            let sc_coeff = if duck_target < self.music_gain {
                attack_coeff
            } else {
                release_coeff
            };
            self.music_gain += sc_coeff * (duck_target - self.music_gain);
            let music_sample = self.music_queue.pop_front().unwrap_or(0.0) * self.music_gain;

            // Layer 1: Micro-presence room air
            let air = self.next_room_air();

            // Soft-clip limiter (tanh-like knee above 0.92) to prevent digital clipping
            let voice_mix = speech_sample + overlay_sample;
            let bed_mix = music_sample + air;

            if ch == 1 {
                let mixed = soft_limit(voice_mix + bed_mix);
                out.push((mixed * 32767.0).round() as i16);
            } else {
                // Pan voice subtly while keeping music/room air centered
                let l = soft_limit(voice_mix * pan_l * 1.4142 + bed_mix);
                let r = soft_limit(voice_mix * pan_r * 1.4142 + bed_mix);
                out.push((l * 32767.0).round() as i16);
                out.push((r * 32767.0).round() as i16);
            }
        }

        RenderedMixFrame {
            pcm: out,
            channels: self.config.channels,
            sample_rate: self.config.sample_rate,
            delivered_speech_ms: self.delivered_speech_ms(),
            queued_speech_ms: self.queued_speech_ms(),
            speech_gain: self.speech_gain,
            music_gain: self.music_gain,
            interrupt_fade_complete: self.interrupt_fade_complete,
            overlap_state: self.overlap_state,
        }
    }
}

#[inline]
fn soft_limit(x: f32) -> f32 {
    if x.abs() <= 0.92 {
        x
    } else {
        x.signum() * (0.92 + 0.08 * ((x.abs() - 0.92) / 0.08).tanh())
    }
}

// ============================================================================
// NAPI BINDINGS
// ============================================================================

#[napi(object)]
pub struct NativeDuplexMixerConfig {
    pub sample_rate: Option<u32>,
    pub channels: Option<u32>,
    pub room_air_enabled: Option<bool>,
    pub uncertain_duck_gain: Option<f64>,
    pub ramp_ms: Option<f64>,
    pub music_duck_gain: Option<f64>,
}

#[napi(object)]
pub struct NativeMixFrameResult {
    pub pcm: Int16Array,
    pub channels: u32,
    pub sample_rate: u32,
    pub delivered_speech_ms: f64,
    pub queued_speech_ms: f64,
    pub speech_gain: f64,
    pub music_gain: f64,
    pub interrupt_fade_complete: bool,
    pub overlap_state: String,
}

#[napi]
pub struct NativeDuplexMixer {
    inner: DuplexMixer,
}

#[napi]
impl NativeDuplexMixer {
    #[napi(constructor)]
    pub fn new(config: Option<NativeDuplexMixerConfig>) -> Self {
        let mut cfg = DuplexMixerConfig::default();
        if let Some(c) = config {
            if let Some(sr) = c.sample_rate {
                cfg.sample_rate = sr;
            }
            if let Some(ch) = c.channels {
                cfg.channels = ch;
            }
            if let Some(air) = c.room_air_enabled {
                cfg.room_air_enabled = air;
            }
            if let Some(dg) = c.uncertain_duck_gain {
                if dg.is_finite() {
                    cfg.uncertain_duck_gain = dg as f32;
                }
            }
            if let Some(rm) = c.ramp_ms {
                if rm.is_finite() {
                    cfg.ramp_ms = rm as f32;
                }
            }
            if let Some(mg) = c.music_duck_gain {
                if mg.is_finite() {
                    cfg.music_duck_gain = mg as f32;
                }
            }
        }
        Self {
            inner: DuplexMixer::new(cfg),
        }
    }

    #[napi]
    pub fn begin_reply(&mut self) {
        self.inner.begin_reply();
    }

    #[napi]
    pub fn push_speech(&mut self, samples: Int16Array) {
        self.inner.push_speech_i16(samples.as_ref());
    }

    #[napi]
    pub fn push_overlay(&mut self, samples: Int16Array) {
        self.inner.push_overlay_i16(samples.as_ref());
    }

    #[napi]
    pub fn trigger_nonverbal_overlay(
        &mut self,
        kind: String,
        duration_ms: f64,
        intensity: f64,
        speaker_f0_hz: Option<f64>,
    ) -> bool {
        self.inner.trigger_nonverbal_overlay(
            &kind,
            duration_ms,
            intensity as f32,
            speaker_f0_hz.map(|v| v as f32),
        )
    }

    #[napi]
    pub fn push_music(&mut self, samples: Int16Array) {
        self.inner.push_music_i16(samples.as_ref());
    }

    /// "clear" | "uncertain_overlap" | "confirmed_interrupt"
    #[napi]
    pub fn set_overlap_state(&mut self, state: String) {
        self.inner.set_overlap_state(OverlapState::parse(&state));
    }

    #[napi]
    pub fn set_caller_activity(&mut self, rms: f64) {
        self.inner.set_caller_activity(rms as f32);
    }

    #[napi]
    pub fn set_entrainment_gain_db(&mut self, gain_db: f64) {
        self.inner.set_entrainment_gain_db(gain_db as f32);
    }

    #[napi]
    pub fn set_pan(&mut self, pan: f64) {
        self.inner.set_pan(pan as f32);
    }

    #[napi]
    pub fn set_room_air_enabled(&mut self, enabled: bool) {
        self.inner.set_room_air_enabled(enabled);
    }

    #[napi]
    pub fn render_frame(&mut self, samples_per_channel: u32) -> NativeMixFrameResult {
        let r = self.inner.render_frame(samples_per_channel as usize);
        NativeMixFrameResult {
            pcm: Int16Array::new(r.pcm),
            channels: r.channels,
            sample_rate: r.sample_rate,
            delivered_speech_ms: r.delivered_speech_ms,
            queued_speech_ms: r.queued_speech_ms,
            speech_gain: r.speech_gain as f64,
            music_gain: r.music_gain as f64,
            interrupt_fade_complete: r.interrupt_fade_complete,
            overlap_state: r.overlap_state.as_str().to_string(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dc_speech(len: usize, val: i16) -> Vec<i16> {
        vec![val; len]
    }

    #[test]
    fn uncertain_overlap_ducks_smoothly_and_swells_back_without_dropping_speech() {
        let mut mixer = DuplexMixer::new(DuplexMixerConfig {
            sample_rate: 24_000,
            channels: 1,
            room_air_enabled: false,
            uncertain_duck_gain: 0.4,
            ramp_ms: 40.0,
            ..Default::default()
        });
        mixer.begin_reply();
        mixer.push_speech_i16(&dc_speech(4800, 16_000)); // 200 ms

        // 20 ms normal
        let f1 = mixer.render_frame(480);
        assert!((f1.speech_gain - 1.0).abs() < 1e-3);

        // Uncertain overlap -> ducks over 40 ms (2 frames)
        mixer.set_overlap_state(OverlapState::UncertainOverlap);
        let _f2 = mixer.render_frame(480);
        let f3 = mixer.render_frame(480);
        assert!(
            (f3.speech_gain - 0.4).abs() < 0.05,
            "Expected ducked gain ~0.4, got {}",
            f3.speech_gain
        );
        // Speech was NOT flushed!
        assert!(f3.queued_speech_ms > 100.0);

        // False alarm ("mm-hmm") ends -> swell smoothly back to 1.0 with zero stutter
        mixer.set_overlap_state(OverlapState::Clear);
        let _f4 = mixer.render_frame(480);
        let f5 = mixer.render_frame(480);
        assert!(
            (f5.speech_gain - 1.0).abs() < 0.05,
            "Expected swelled gain ~1.0, got {}",
            f5.speech_gain
        );
    }

    #[test]
    fn confirmed_interrupt_fades_out_smoothly_and_flushes_unplayed_speech() {
        let mut mixer = DuplexMixer::new(DuplexMixerConfig {
            sample_rate: 24_000,
            channels: 1,
            room_air_enabled: false,
            ramp_ms: 40.0,
            ..Default::default()
        });
        mixer.begin_reply();
        mixer.push_speech_i16(&dc_speech(24_000, 16_000)); // 1000 ms

        // Play 40 ms
        let _ = mixer.render_frame(480);
        let _ = mixer.render_frame(480);

        // Confirm interrupt -> fades to 0 over 40 ms and flushes remaining ~920 ms
        mixer.set_overlap_state(OverlapState::ConfirmedInterrupt);
        let fade1 = mixer.render_frame(480);
        let fade2 = mixer.render_frame(480);

        assert!(fade1.pcm[0] > fade1.pcm[479], "Expected smooth downward fade");
        assert!(fade2.interrupt_fade_complete);
        assert_eq!(fade2.queued_speech_ms, 0.0);
        // Delivered speech should be ~80 ms (40 ms played + ~38 ms audible fade), NOT 1000 ms
        assert!(
            fade2.delivered_speech_ms >= 65.0 && fade2.delivered_speech_ms <= 90.0,
            "Unexpected delivered_speech_ms: {}",
            fade2.delivered_speech_ms
        );
    }

    #[test]
    fn sidechain_ducks_music_when_speech_plays_and_releases_after() {
        let mut mixer = DuplexMixer::new(DuplexMixerConfig {
            sample_rate: 24_000,
            channels: 1,
            room_air_enabled: false,
            music_duck_gain: 0.2,
            ..Default::default()
        });
        mixer.push_music_i16(&dc_speech(24_000, 10_000));
        mixer.push_speech_i16(&dc_speech(4_800, 12_000)); // 200 ms speech

        // During speech, music gain should drop toward 0.2
        let mut min_music_gain = 1.0f32;
        for _ in 0..10 {
            let f = mixer.render_frame(480);
            min_music_gain = min_music_gain.min(f.music_gain);
        }
        assert!(min_music_gain < 0.35, "Expected sidechain duck <0.35, got {min_music_gain}");

        // After speech finishes, music gain should smoothly recover
        let mut final_gain = min_music_gain;
        for _ in 0..30 {
            let f = mixer.render_frame(480);
            final_gain = f.music_gain;
        }
        assert!(final_gain > 0.70, "Expected music release >0.70, got {final_gain}");
    }

    #[test]
    fn stereo_pan_separates_channels_for_multi_persona() {
        let mut mixer = DuplexMixer::new(DuplexMixerConfig {
            sample_rate: 24_000,
            channels: 2,
            room_air_enabled: false,
            ..Default::default()
        });
        mixer.begin_reply();
        mixer.set_pan(-0.6); // Left persona
        mixer.push_speech_i16(&dc_speech(480, 12_000));
        let f = mixer.render_frame(480);
        assert_eq!(f.pcm.len(), 960);
        let left = f.pcm[100].abs();
        let right = f.pcm[101].abs();
        assert!(left > right * 2, "Expected left channel louder when panned left: L={left}, R={right}");
    }
}
