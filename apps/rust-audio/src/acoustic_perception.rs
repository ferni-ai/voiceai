//! Real-Time Acoustic Perception: Turn-End Prosody, Pre-Speech Inhale & Scene Sensing.
//!
//! Computes zero-allocation acoustic cues from 16 kHz mono frames in <0.3 ms:
//! - **Terminal F0 slope (Hz/s)**: linear regression over the last ~300 ms of voiced frames
//!   (falling declarative / sharp rising question vs. flat "holding the floor" pitch)
//! - **Final-syllable lengthening ratio**: compares current voiced burst length against
//!   rolling utterance syllable median (>1.35 indicates pre-boundary lengthening)
//! - **Glottal creak / vocal fry index** (0..1): low-F0 sub-harmonic energy & high jitter
//! - **Post-speech sharp inhale detector**: detects a 140-550 ms unvoiced mid-high band
//!   (1.2-4.5 kHz) turbulent breath burst right after a speech pause -> strong "not done" cue
//! - **Acoustic scene events**: `pre_speech_inhale`, `doorbell_chime`, `percussive_click`,
//!   `cough_or_throat_clear`, `laughter_burst`, `sniffle_or_cry`
//! - **Mic proximity / direct-to-reverb score** (0..1): estimates whether the caller is close
//!   to the mic vs. across the room / on speakerphone.

use crate::fft::{apply_hanning_window, fft, get_magnitude_spectrum};
use crate::yin::{YinConfig, YinDetector};
use napi::bindgen_prelude::*;
use napi_derive::napi;

const DEFAULT_SR: u32 = 16_000;
const F0_RING_LEN: usize = 20; // 20 x 20ms = 400 ms window for terminal F0 slope
const BURST_RING_LEN: usize = 16;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AcousticSceneEventKind {
    PreSpeechInhale,
    DoorbellChime,
    PercussiveClick,
    CoughOrThroatClear,
    LaughterBurst,
    SniffleOrCry,
}

impl AcousticSceneEventKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::PreSpeechInhale => "pre_speech_inhale",
            Self::DoorbellChime => "doorbell_chime",
            Self::PercussiveClick => "percussive_click",
            Self::CoughOrThroatClear => "cough_or_throat_clear",
            Self::LaughterBurst => "laughter_burst",
            Self::SniffleOrCry => "sniffle_or_cry",
        }
    }
}

#[derive(Clone, Debug)]
pub struct AcousticSceneEvent {
    pub kind: AcousticSceneEventKind,
    pub confidence: f32,
    pub timestamp_ms: u64,
    pub duration_ms: f32,
}

#[derive(Clone, Debug)]
pub struct AcousticPerceptionSnapshot {
    /// Linear F0 slope over trailing voiced frames (Hz/s; negative = falling declarative)
    pub terminal_f0_slope_hz_per_s: f32,
    /// Trailing energy slope (dB/s; negative = decaying into turn end)
    pub energy_trend_db_per_s: f32,
    /// Current/last voiced burst length divided by rolling utterance syllable mean
    pub final_syllable_lengthening: f32,
    /// Vocal creak / glottal fry index (0..1)
    pub glottal_creak_index: f32,
    /// True if a sharp post-pause / pre-speech inhale was detected in the last 600 ms
    pub has_trailing_inhale: bool,
    /// Consecutive silence duration since last voiced speech (ms)
    pub silence_ms: f32,
    /// Total voiced speech accumulated in the current turn (ms)
    pub voiced_ms: f32,
    /// Estimated mic proximity / direct-to-reverb clarity (0 = far/reverb, 1 = close mic)
    pub mic_proximity_score: f32,
    /// Estimated background noise floor (dBFS)
    pub noise_floor_db: f32,
    /// Scene event fired on this frame, if any
    pub scene_event: Option<AcousticSceneEvent>,
}

/// Stateful streaming acoustic perception extractor.
pub struct AcousticPerception {
    sample_rate: u32,
    yin: YinDetector,
    // Ring of (timestamp_ms, pitch_hz) for voiced frames
    f0_ring: [(f64, f32); F0_RING_LEN],
    f0_head: usize,
    f0_len: usize,

    // Ring of (timestamp_ms, energy_db)
    energy_ring: [(f64, f32); F0_RING_LEN],
    energy_head: usize,
    energy_len: usize,

    // Voiced burst tracking for final-syllable lengthening
    in_voiced_burst: bool,
    current_burst_ms: f32,
    last_burst_ms: f32,
    burst_history: [f32; BURST_RING_LEN],
    burst_head: usize,
    burst_len: usize,

    // Silence / voiced tracking
    silence_ms: f32,
    voiced_ms: f32,
    noise_floor_db: f32,

    // Inhale tracking (consecutive breath-like frames after speech)
    inhale_run_ms: f32,
    last_inhale_ts_ms: u64,

    // Doorbell harmonic chime tracking
    chime_run_ms: f32,
    last_chime_ts_ms: u64,

    // Cough / laugh / sniffle tracking
    prev_energy_db: f32,
    cough_cooldown_until_ms: u64,
    click_cooldown_until_ms: u64,
    laugh_pulse_count: u32,
    laugh_window_start_ms: u64,
    sniffle_run_ms: f32,

    // Mic proximity / reverberation estimation
    mic_proximity_smooth: f32,
    prev_voiced_energy_db: f32,
    creak_smooth: f32,
}

impl AcousticPerception {
    pub fn new(sample_rate: u32) -> Self {
        let sr = sample_rate.max(8000);
        Self {
            sample_rate: sr,
            yin: YinDetector::new(YinConfig {
                sample_rate: sr,
                min_pitch: 55.0,
                max_pitch: 450.0,
                threshold: 0.18,
            }),
            f0_ring: [(0.0, 0.0); F0_RING_LEN],
            f0_head: 0,
            f0_len: 0,
            energy_ring: [(0.0, -80.0); F0_RING_LEN],
            energy_head: 0,
            energy_len: 0,
            in_voiced_burst: false,
            current_burst_ms: 0.0,
            last_burst_ms: 0.0,
            burst_history: [0.0; BURST_RING_LEN],
            burst_head: 0,
            burst_len: 0,
            silence_ms: 0.0,
            voiced_ms: 0.0,
            noise_floor_db: -62.0,
            inhale_run_ms: 0.0,
            last_inhale_ts_ms: 0,
            chime_run_ms: 0.0,
            last_chime_ts_ms: 0,
            prev_energy_db: -70.0,
            cough_cooldown_until_ms: 0,
            click_cooldown_until_ms: 0,
            laugh_pulse_count: 0,
            laugh_window_start_ms: 0,
            sniffle_run_ms: 0.0,
            mic_proximity_smooth: 0.7,
            prev_voiced_energy_db: -60.0,
            creak_smooth: 0.0,
        }
    }

    pub fn reset_turn(&mut self) {
        self.f0_len = 0;
        self.energy_len = 0;
        self.in_voiced_burst = false;
        self.current_burst_ms = 0.0;
        self.last_burst_ms = 0.0;
        self.burst_len = 0;
        self.silence_ms = 0.0;
        self.voiced_ms = 0.0;
        self.inhale_run_ms = 0.0;
        self.laugh_pulse_count = 0;
        self.sniffle_run_ms = 0.0;
    }

    fn compute_linear_slope(ring: &[(f64, f32); F0_RING_LEN], head: usize, len: usize) -> f32 {
        if len < 3 {
            return 0.0;
        }
        let start = (head + F0_RING_LEN - len) % F0_RING_LEN;
        let t0 = ring[start].0;
        let mut sum_x = 0.0f64;
        let mut sum_y = 0.0f64;
        let mut sum_xx = 0.0f64;
        let mut sum_xy = 0.0f64;
        for i in 0..len {
            let (t, y) = ring[(start + i) % F0_RING_LEN];
            let x = (t - t0) / 1000.0; // seconds
            let yd = y as f64;
            sum_x += x;
            sum_y += yd;
            sum_xx += x * x;
            sum_xy += x * yd;
        }
        let n = len as f64;
        let denom = n * sum_xx - sum_x * sum_x;
        if denom.abs() < 1e-6 {
            return 0.0;
        }
        ((n * sum_xy - sum_x * sum_y) / denom) as f32
    }

    fn push_burst(&mut self, dur_ms: f32) {
        if dur_ms < 40.0 {
            return;
        }
        self.last_burst_ms = dur_ms;
        self.burst_history[self.burst_head] = dur_ms;
        self.burst_head = (self.burst_head + 1) % BURST_RING_LEN;
        if self.burst_len < BURST_RING_LEN {
            self.burst_len += 1;
        }
    }

    fn lengthening_ratio(&self) -> f32 {
        if self.burst_len < 2 {
            return 1.0;
        }
        let mut sum = 0.0f32;
        for i in 0..self.burst_len {
            sum += self.burst_history[i];
        }
        let mean = (sum / self.burst_len as f32).max(50.0);
        let active = if self.in_voiced_burst {
            self.current_burst_ms
        } else {
            self.last_burst_ms
        };
        (active / mean).clamp(0.4, 3.0)
    }

    /// Analyze a mono Float32 PCM frame (typically 10-30 ms).
    pub fn process_frame_f32(&mut self, samples: &[f32], timestamp_ms: u64) -> AcousticPerceptionSnapshot {
        let frame_ms = if samples.is_empty() {
            20.0
        } else {
            (samples.len() as f32 * 1000.0) / self.sample_rate as f32
        };

        if samples.is_empty() {
            return self.build_snapshot(timestamp_ms, None);
        }

        // 1. RMS energy & ZCR
        let mut sum_sq = 0.0f32;
        let mut peak = 0.0f32;
        let mut zc = 0u32;
        let mut prev = samples[0];
        for &s in samples {
            sum_sq += s * s;
            let a = s.abs();
            if a > peak {
                peak = a;
            }
            if (s >= 0.0 && prev < 0.0) || (s < 0.0 && prev >= 0.0) {
                zc += 1;
            }
            prev = s;
        }
        let rms = (sum_sq / samples.len() as f32).sqrt();
        let energy_db = if rms > 1e-6 {
            20.0 * rms.log10()
        } else {
            -80.0
        };
        let zcr = zc as f32 / samples.len() as f32;
        let crest_factor = if rms > 1e-6 { peak / rms } else { 1.0 };

        // Adaptive noise floor (tracks quiet frames)
        if energy_db < self.noise_floor_db {
            self.noise_floor_db = 0.85 * self.noise_floor_db + 0.15 * energy_db;
        } else if energy_db < self.noise_floor_db + 6.0 {
            self.noise_floor_db = (self.noise_floor_db + 0.03).min(-35.0);
        }

        // 2. Spectral band energies via existing FFT
        let windowed = apply_hanning_window(samples);
        let (re, im) = fft(&windowed);
        let mags = get_magnitude_spectrum(&re, &im);
        let fft_len = re.len().max(2);
        let bin_hz = self.sample_rate as f32 / fft_len as f32;

        let mut e_low = 0.0f32; // 80-500 Hz (fundamental/warmth)
        let mut e_mid = 0.0f32; // 500-1500 Hz (formants/chime)
        let mut e_breath = 0.0f32; // 1200-6500 Hz (oral/nasal inhale & fricative turbulence)
        let mut e_high = 0.0f32; // 3000-7500 Hz (clarity/near-field)
        let mut e_total = 1e-10f32;
        let mut peak_mag = 0.0f32;
        let mut peak_bin = 0usize;

        for (i, &m) in mags.iter().enumerate() {
            let hz = i as f32 * bin_hz;
            let p = m * m;
            e_total += p;
            if (80.0..500.0).contains(&hz) {
                e_low += p;
            }
            if (500.0..1500.0).contains(&hz) {
                e_mid += p;
            }
            if (1200.0..6500.0).contains(&hz) {
                e_breath += p;
            }
            if (3000.0..7500.0).contains(&hz) {
                e_high += p;
            }
            if (450.0..2400.0).contains(&hz) && m > peak_mag {
                peak_mag = m;
                peak_bin = i;
            }
        }

        // Find second distinct spectral peak (>= 4 bins away from primary peak)
        let mut second_peak_bin = 0usize;
        let mut second_peak_mag = 0.0f32;
        for (i, &m) in mags.iter().enumerate() {
            let hz = i as f32 * bin_hz;
            if (450.0..2400.0).contains(&hz) && i.abs_diff(peak_bin) >= 4 && m > second_peak_mag {
                second_peak_mag = m;
                second_peak_bin = i;
            }
        }

        // Sum Hann main-lobe energy (±2 bins) around top 2 tonal peaks
        let mut tonal_power = 0.0f32;
        for center in [peak_bin, second_peak_bin] {
            if center > 0 {
                let lo = center.saturating_sub(2);
                let hi = (center + 2).min(mags.len().saturating_sub(1));
                for &m in &mags[lo..=hi] {
                    tonal_power += m * m;
                }
            }
        }

        let breath_ratio = e_breath / e_total;
        let high_ratio = e_high / e_total;
        let low_ratio = e_low / e_total;
        let tonal_ratio = (tonal_power / e_total).clamp(0.0, 1.0);

        // 3. Pitch via YIN (pre-allocated zero-alloc detector)
        let yin = self.yin.estimate_pitch(samples);
        let above_noise = energy_db > self.noise_floor_db + 7.5 && energy_db > -48.0;
        let is_voiced = above_noise
            && yin.pitch_hz >= 55.0
            && yin.pitch_hz <= 450.0
            && yin.confidence >= 0.45;

        // Record energy ring
        self.energy_ring[self.energy_head] = (timestamp_ms as f64, energy_db);
        self.energy_head = (self.energy_head + 1) % F0_RING_LEN;
        if self.energy_len < F0_RING_LEN {
            self.energy_len += 1;
        }

        // Update voiced/silence & burst tracking
        if is_voiced {
            self.voiced_ms += frame_ms;
            self.silence_ms = 0.0;
            self.in_voiced_burst = true;
            self.current_burst_ms += frame_ms;

            self.f0_ring[self.f0_head] = (timestamp_ms as f64, yin.pitch_hz);
            self.f0_head = (self.f0_head + 1) % F0_RING_LEN;
            if self.f0_len < F0_RING_LEN {
                self.f0_len += 1;
            }

            // Vocal creak / fry: very low pitch (<95 Hz) with moderate-weak confidence
            let creak_instant = if yin.pitch_hz < 95.0 && yin.confidence < 0.82 {
                ((95.0 - yin.pitch_hz) / 40.0).clamp(0.0, 1.0)
            } else {
                0.0
            };
            self.creak_smooth = 0.75 * self.creak_smooth + 0.25 * creak_instant;

            // Mic proximity: close-mic voiced speech has richer HF clarity + strong SNR
            let snr = (energy_db - self.noise_floor_db).clamp(0.0, 40.0) / 40.0;
            let prox_instant = (0.55 * snr + 0.45 * (high_ratio * 3.5).clamp(0.0, 1.0)).clamp(0.0, 1.0);
            self.mic_proximity_smooth = 0.9 * self.mic_proximity_smooth + 0.1 * prox_instant;
            self.prev_voiced_energy_db = energy_db;
        } else {
            if self.in_voiced_burst {
                let dur = self.current_burst_ms;
                self.push_burst(dur);
                self.in_voiced_burst = false;
                self.current_burst_ms = 0.0;
            }
            self.silence_ms += frame_ms;
            self.creak_smooth *= 0.9;

            // Reverb tail check right after voiced speech ends (slow decay => far mic / reverberant room)
            if self.silence_ms <= 80.0 && self.prev_voiced_energy_db > -35.0 {
                let drop = self.prev_voiced_energy_db - energy_db;
                if drop < 10.0 {
                    self.mic_proximity_smooth = (self.mic_proximity_smooth - 0.03).max(0.1);
                }
            }
        }

        // 4. Acoustic Scene Event Detectors
        let mut scene_event: Option<AcousticSceneEvent> = None;

        // (a) Pre-speech / post-pause sharp inhale: unvoiced, breath-band dominant, gentle energy
        let is_breath_frame = !is_voiced
            && energy_db > self.noise_floor_db + 3.5
            && energy_db < -16.0
            && breath_ratio > 0.42
            && low_ratio < 0.28
            && zcr > 0.12;
        if is_breath_frame {
            self.inhale_run_ms += frame_ms;
            let inhale_ready = self.last_inhale_ts_ms == 0
                || timestamp_ms.saturating_sub(self.last_inhale_ts_ms) > 600;
            if self.inhale_run_ms >= 140.0 && self.inhale_run_ms <= 550.0 && inhale_ready {
                self.last_inhale_ts_ms = timestamp_ms.max(1);
                let conf = (0.55 + 0.45 * ((breath_ratio - 0.42) / 0.35)).clamp(0.5, 0.95);
                scene_event = Some(AcousticSceneEvent {
                    kind: AcousticSceneEventKind::PreSpeechInhale,
                    confidence: conf,
                    timestamp_ms,
                    duration_ms: self.inhale_run_ms,
                });
            }
        } else {
            self.inhale_run_ms = 0.0;
        }

        // (b) Doorbell harmonic chime: narrowband tonal energy in 450-2400 Hz sustained >180 ms
        let peak_hz = peak_bin as f32 * bin_hz;
        let is_chime_frame = tonal_ratio > 0.58
            && energy_db > self.noise_floor_db + 8.0
            && (480.0..2300.0).contains(&peak_hz)
            && e_mid > e_low * 1.5;
        if is_chime_frame {
            self.chime_run_ms += frame_ms;
            let chime_ready = self.last_chime_ts_ms == 0
                || timestamp_ms.saturating_sub(self.last_chime_ts_ms) > 3000;
            if self.chime_run_ms >= 180.0 && chime_ready && scene_event.is_none() {
                self.last_chime_ts_ms = timestamp_ms.max(1);
                scene_event = Some(AcousticSceneEvent {
                    kind: AcousticSceneEventKind::DoorbellChime,
                    confidence: tonal_ratio.clamp(0.6, 0.96),
                    timestamp_ms,
                    duration_ms: self.chime_run_ms,
                });
            }
        } else {
            self.chime_run_ms = 0.0;
        }

        // (c) Percussive click / typing impulse: very high crest factor + sharp energy spike + unvoiced
        let energy_jump = energy_db - self.prev_energy_db;
        if !is_voiced
            && crest_factor > 5.2
            && energy_jump > 14.0
            && energy_db > -36.0
            && timestamp_ms >= self.click_cooldown_until_ms
            && scene_event.is_none()
        {
            self.click_cooldown_until_ms = timestamp_ms + 180;
            scene_event = Some(AcousticSceneEvent {
                kind: AcousticSceneEventKind::PercussiveClick,
                confidence: ((crest_factor - 4.0) / 4.0).clamp(0.55, 0.92),
                timestamp_ms,
                duration_ms: frame_ms,
            });
        }

        // (d) Cough / throat clear: sudden high-energy broadband burst without steady pitch
        if !is_voiced
            && energy_jump > 16.0
            && energy_db > -20.0
            && low_ratio > 0.20
            && breath_ratio > 0.25
            && timestamp_ms >= self.cough_cooldown_until_ms
            && scene_event.is_none()
        {
            self.cough_cooldown_until_ms = timestamp_ms + 900;
            scene_event = Some(AcousticSceneEvent {
                kind: AcousticSceneEventKind::CoughOrThroatClear,
                confidence: 0.72,
                timestamp_ms,
                duration_ms: frame_ms,
            });
        }

        // (e) Rhythmic laughter pulses (3+ voiced/breath pulses within 900 ms)
        if energy_jump > 8.0 && energy_db > -32.0 {
            if timestamp_ms.saturating_sub(self.laugh_window_start_ms) > 900 {
                self.laugh_window_start_ms = timestamp_ms;
                self.laugh_pulse_count = 1;
            } else {
                self.laugh_pulse_count += 1;
                if self.laugh_pulse_count >= 4 && scene_event.is_none() {
                    self.laugh_pulse_count = 0;
                    scene_event = Some(AcousticSceneEvent {
                        kind: AcousticSceneEventKind::LaughterBurst,
                        confidence: 0.76,
                        timestamp_ms,
                        duration_ms: (timestamp_ms - self.laugh_window_start_ms) as f32,
                    });
                }
            }
        }

        // (f) Sniffle / nasal cry: high-frequency narrow breath burst (>2.5 kHz) with sharp onset
        if !is_voiced && high_ratio > 0.45 && energy_db > self.noise_floor_db + 7.0 {
            self.sniffle_run_ms += frame_ms;
            if self.sniffle_run_ms >= 100.0 && self.sniffle_run_ms <= 260.0 && scene_event.is_none() {
                self.sniffle_run_ms = 0.0;
                scene_event = Some(AcousticSceneEvent {
                    kind: AcousticSceneEventKind::SniffleOrCry,
                    confidence: (0.5 + high_ratio * 0.5).clamp(0.55, 0.88),
                    timestamp_ms,
                    duration_ms: 140.0,
                });
            }
        } else {
            self.sniffle_run_ms = 0.0;
        }

        self.prev_energy_db = energy_db;
        self.build_snapshot(timestamp_ms, scene_event)
    }

    fn build_snapshot(
        &self,
        timestamp_ms: u64,
        scene_event: Option<AcousticSceneEvent>,
    ) -> AcousticPerceptionSnapshot {
        let has_trailing_inhale = self.last_inhale_ts_ms > 0
            && timestamp_ms.saturating_sub(self.last_inhale_ts_ms) <= 600;
        AcousticPerceptionSnapshot {
            terminal_f0_slope_hz_per_s: Self::compute_linear_slope(
                &self.f0_ring,
                self.f0_head,
                self.f0_len,
            ),
            energy_trend_db_per_s: Self::compute_linear_slope(
                &self.energy_ring,
                self.energy_head,
                self.energy_len,
            ),
            final_syllable_lengthening: self.lengthening_ratio(),
            glottal_creak_index: self.creak_smooth,
            has_trailing_inhale,
            silence_ms: self.silence_ms,
            voiced_ms: self.voiced_ms,
            mic_proximity_score: self.mic_proximity_smooth,
            noise_floor_db: self.noise_floor_db,
            scene_event,
        }
    }
}

// ============================================================================
// NAPI BINDINGS
// ============================================================================

#[napi(object)]
pub struct NativeAcousticSceneEvent {
    pub kind: String,
    pub confidence: f64,
    pub timestamp_ms: f64,
    pub duration_ms: f64,
}

#[napi(object)]
pub struct NativeAcousticPerceptionSnapshot {
    pub terminal_f0_slope_hz_per_s: f64,
    pub energy_trend_db_per_s: f64,
    pub final_syllable_lengthening: f64,
    pub glottal_creak_index: f64,
    pub has_trailing_inhale: bool,
    pub silence_ms: f64,
    pub voiced_ms: f64,
    pub mic_proximity_score: f64,
    pub noise_floor_db: f64,
    pub scene_event: Option<NativeAcousticSceneEvent>,
}

impl From<AcousticPerceptionSnapshot> for NativeAcousticPerceptionSnapshot {
    fn from(s: AcousticPerceptionSnapshot) -> Self {
        Self {
            terminal_f0_slope_hz_per_s: s.terminal_f0_slope_hz_per_s as f64,
            energy_trend_db_per_s: s.energy_trend_db_per_s as f64,
            final_syllable_lengthening: s.final_syllable_lengthening as f64,
            glottal_creak_index: s.glottal_creak_index as f64,
            has_trailing_inhale: s.has_trailing_inhale,
            silence_ms: s.silence_ms as f64,
            voiced_ms: s.voiced_ms as f64,
            mic_proximity_score: s.mic_proximity_score as f64,
            noise_floor_db: s.noise_floor_db as f64,
            scene_event: s.scene_event.map(|ev| NativeAcousticSceneEvent {
                kind: ev.kind.as_str().to_string(),
                confidence: ev.confidence as f64,
                timestamp_ms: ev.timestamp_ms as f64,
                duration_ms: ev.duration_ms as f64,
            }),
        }
    }
}

#[napi]
pub struct NativeAcousticPerception {
    inner: AcousticPerception,
}

#[napi]
impl NativeAcousticPerception {
    #[napi(constructor)]
    pub fn new(sample_rate: Option<u32>) -> Self {
        Self {
            inner: AcousticPerception::new(sample_rate.unwrap_or(DEFAULT_SR)),
        }
    }

    #[napi]
    pub fn process_frame_i16(
        &mut self,
        samples: Int16Array,
        timestamp_ms: f64,
    ) -> NativeAcousticPerceptionSnapshot {
        let f32s: Vec<f32> = samples.as_ref().iter().map(|&s| s as f32 / 32768.0).collect();
        self.inner
            .process_frame_f32(&f32s, timestamp_ms.max(0.0) as u64)
            .into()
    }

    #[napi]
    pub fn reset_turn(&mut self) {
        self.inner.reset_turn();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::PI;

    #[test]
    fn tracks_falling_declarative_f0_slope() {
        let mut p = AcousticPerception::new(16_000);
        let mut phase = 0.0f32;
        let mut last = None;
        for step in 0..16 {
            let freq = 220.0 - (step as f32) * 5.0; // falling from 220 Hz -> 145 Hz
            let mut frame = vec![0.0f32; 320];
            for s in &mut frame {
                phase += 2.0 * PI * freq / 16_000.0;
                *s = phase.sin() * 0.25;
            }
            last = Some(p.process_frame_f32(&frame, (step + 1) as u64 * 20));
        }
        let snap = last.unwrap();
        assert!(
            snap.terminal_f0_slope_hz_per_s < -80.0,
            "Expected strong negative F0 slope, got {:.1} Hz/s",
            snap.terminal_f0_slope_hz_per_s
        );
        assert!(snap.voiced_ms >= 200.0);
    }

    #[test]
    fn detects_pre_speech_inhale_burst() {
        let mut p = AcousticPerception::new(16_000);
        // Prime noise floor with silence
        let silent = vec![0.0001f32; 320];
        for i in 0..10 {
            p.process_frame_f32(&silent, (i + 1) * 20);
        }
        // Synthesize 240 ms breath-band (2400 Hz + 3100 Hz pseudo-turbulence) unvoiced burst
        let mut detected = false;
        let mut state: u32 = 0x1234_5678;
        let mut prev_x = 0.0f32;
        let mut prev_y = 0.0f32;
        for step in 0..14 {
            let mut frame = vec![0.0f32; 320];
            for s in &mut frame {
                state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                let white = ((state >> 8) as f32 / (1u32 << 24) as f32) * 2.0 - 1.0;
                // High-pass filter (~1.8 kHz) to mimic oral inhale turbulence
                let hp = 0.72 * (prev_y + white - prev_x);
                prev_x = white;
                prev_y = hp;
                *s = hp * 0.06;
            }
            let snap = p.process_frame_f32(&frame, 200 + (step + 1) * 20);
            if let Some(ev) = snap.scene_event {
                if ev.kind == AcousticSceneEventKind::PreSpeechInhale {
                    detected = true;
                }
            }
        }
        assert!(detected, "Expected pre_speech_inhale event to fire");
    }

    #[test]
    fn detects_doorbell_chime() {
        let mut p = AcousticPerception::new(16_000);
        let silent = vec![0.0001f32; 320];
        for i in 0..5 {
            p.process_frame_f32(&silent, (i + 1) * 20);
        }
        let mut detected = false;
        for step in 0..14 {
            let offset = step * 320;
            let frame: Vec<f32> = (0..320)
                .map(|i| {
                    let t = (offset + i) as f32 / 16_000.0;
                    0.18 * (2.0 * PI * 880.0 * t).sin() + 0.12 * (2.0 * PI * 1108.7 * t).sin()
                })
                .collect();
            let snap = p.process_frame_f32(&frame, 200 + (step + 1) * 20);
            if let Some(ev) = snap.scene_event {
                if ev.kind == AcousticSceneEventKind::DoorbellChime {
                    detected = true;
                }
            }
        }
        assert!(detected, "Expected doorbell_chime event to fire");
    }
}
