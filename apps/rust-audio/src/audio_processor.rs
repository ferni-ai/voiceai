//! Session-Scoped Audio Processor
//!
//! Main processor that combines:
//! - Pre-allocated buffer pool (zero per-frame allocations)
//! - Ring buffer for streaming analysis
//! - Feature extraction (pitch, energy, ZCR, real voice quality DSP)
//! - Streaming paralinguistic event detection (sigh, voice crack/sob, laugh)
//! - State tracking (speech detection, trends)
//!
//! Designed for real-time voice agent audio processing with
//! minimal GC pressure on the Node.js side.

use ringbuf::traits::{Consumer, Observer, RingBuffer, SplitRef};
use ringbuf::HeapRb;

use crate::buffer_pool::{BufferPool, BufferPoolConfig, ConversionBuffer};
use crate::feature_extraction::{FeatureConfig, FeatureExtractor, FrameFeatures};
use crate::paralinguistic_events::{
    ParalinguisticEvent, ParalinguisticEventDetector, ParalinguisticFrameInput,
};

/// Configuration for the audio processor
#[derive(Debug, Clone)]
pub struct AudioProcessorConfig {
    /// Sample rate in Hz
    pub sample_rate: u32,
    /// Ring buffer size in seconds
    pub ring_buffer_seconds: f32,
    /// Analysis window size in samples
    pub window_size: usize,
    /// Maximum frame size to support (samples)
    pub max_frame_size: usize,
    /// History size for trend detection
    pub history_size: usize,
}

impl Default for AudioProcessorConfig {
    fn default() -> Self {
        Self {
            sample_rate: 16000,
            ring_buffer_seconds: 3.0,
            window_size: 512,
            max_frame_size: 1024, // 64ms @ 16kHz
            history_size: 20,
        }
    }
}

/// Pitch trend direction
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PitchTrend {
    Rising,
    Falling,
    Stable,
}

/// Complete prosody analysis result
#[derive(Debug, Clone)]
pub struct ProsodyResult {
    /// Current pitch estimate (Hz)
    pub pitch_hz: f32,
    /// Pitch confidence (0-1)
    pub pitch_confidence: f32,
    /// Energy in dB
    pub energy_db: f32,
    /// Short-term energy variance
    pub energy_variance: f32,
    /// Zero crossing rate
    pub zcr: f32,
    /// Is speech detected?
    pub is_speech: bool,
    /// Is voiced speech?
    pub is_voiced: bool,
    /// Current silence duration (ms)
    pub silence_ms: u64,
    /// Pitch trend
    pub pitch_trend: PitchTrend,
    /// Timestamp of analysis
    pub timestamp_ms: u64,
    /// Local cycle-to-cycle pitch perturbation (0..1)
    pub jitter: f32,
    /// Local cycle-to-cycle amplitude perturbation (0..1)
    pub shimmer: f32,
    /// Harmonics-to-Noise Ratio in dB
    pub hnr_db: f32,
    /// Dominant F0 tremor frequency in 3-8 Hz band (Hz)
    pub f0_tremor_hz: f32,
    /// Normalized F0 tremor modulation depth (0..1)
    pub f0_tremor_depth: f32,
    /// Acoustic breathiness (0..1)
    pub breathiness: f32,
    /// Spectral tilt in dB (1.5-4 kHz minus 80-1000 Hz)
    pub spectral_tilt_db: f32,
    /// Paralinguistic event detected on this frame, if any
    pub paralinguistic_event: Option<ParalinguisticEvent>,
}

/// Full features for end-of-utterance analysis
#[derive(Debug, Clone)]
pub struct FullProsodyFeatures {
    /// Mean pitch (Hz)
    pub pitch_mean: f32,
    /// Pitch variance
    pub pitch_variance: f32,
    /// Pitch range (max - min)
    pub pitch_range: f32,
    /// Mean energy (dB)
    pub energy_mean: f32,
    /// Energy variance
    pub energy_variance: f32,
    /// Estimated speech rate (syllables/sec approximation)
    pub speech_rate: f32,
    /// Total utterance duration (ms)
    pub duration_ms: u64,
    /// Speaking ratio (speech time / total time)
    pub speaking_ratio: f32,
    /// Number of pauses detected
    pub pause_count: u32,
    /// Mean local jitter across voiced frames (0..1)
    pub jitter: f32,
    /// Mean local shimmer across voiced frames (0..1)
    pub shimmer: f32,
    /// Mean Harmonics-to-Noise Ratio (dB)
    pub hnr_db: f32,
    /// Dominant F0 tremor frequency (Hz)
    pub f0_tremor_hz: f32,
    /// Peak/mean F0 tremor depth (0..1)
    pub f0_tremor_depth: f32,
    /// Mean breathiness (0..1)
    pub breathiness: f32,
    /// Mean spectral tilt (dB)
    pub spectral_tilt_db: f32,
    /// Streaming paralinguistic events detected during the utterance
    pub paralinguistic_events: Vec<ParalinguisticEvent>,
}

const F0_CONTOUR_CAPACITY: usize = 64;

/// Session-scoped audio processor
///
/// Pre-allocates all buffers at construction time.
/// Call `process_frame` for each incoming audio frame.
pub struct AudioProcessor {
    config: AudioProcessorConfig,

    // Pre-allocated buffers (zero per-frame allocation)
    buffer_pool: BufferPool,
    conversion_buffer: ConversionBuffer,

    // Ring buffer for streaming analysis
    ring_buffer: HeapRb<f32>,

    // Feature extraction & streaming paralinguistic events
    feature_extractor: FeatureExtractor,
    event_detector: ParalinguisticEventDetector,

    // State tracking
    pitch_history: Vec<f32>,
    f0_contour: Vec<f32>,
    energy_history: Vec<f32>,
    /// Active speech frame energy history (not evicted by end-of-turn silence).
    speech_energy_history: Vec<f32>,
    /// Samples in the frame behind each energy_history entry.
    energy_history_samples: Vec<usize>,
    // Voice quality histories
    jitter_history: Vec<f32>,
    shimmer_history: Vec<f32>,
    hnr_history: Vec<f32>,
    breathiness_history: Vec<f32>,
    spectral_tilt_history: Vec<f32>,
    f0_tremor_hz_history: Vec<f32>,
    f0_tremor_depth_history: Vec<f32>,
    /// Length of the frame being analyzed.
    frame_len: usize,
    /// Speech time in finished segments (ms).
    speech_ms_done: u64,
    total_samples: u64,
    last_speech_ms: u64,
    is_in_speech: bool,
    speech_start_ms: u64,
    analysis_count: u64,
    current_time_ms: u64,
    last_frame_ms: u64,
    ema_frame_dt_ms: f32,
}

impl AudioProcessor {
    /// Create a new audio processor for a session
    ///
    /// All buffers are pre-allocated here.
    pub fn new(mut config: AudioProcessorConfig) -> Self {
        // Autocorrelation down to the lowest pitch needs two periods of it:
        // a fixed 512-sample window was shorter than that at every rate
        // (640 at 16 kHz), so pitch always came back 0.
        let min_window =
            2 * (config.sample_rate as f32 / FeatureConfig::default().min_pitch).ceil() as usize;
        config.window_size = config.window_size.max(min_window);
        let ring_size = (config.sample_rate as f32 * config.ring_buffer_seconds) as usize;

        let buffer_pool = BufferPool::new(BufferPoolConfig {
            buffer_size: config.window_size,
            pool_size: 4,
        });

        let conversion_buffer = ConversionBuffer::new(config.max_frame_size);

        let ring_buffer = HeapRb::new(ring_size);

        let feature_extractor = FeatureExtractor::new(FeatureConfig {
            sample_rate: config.sample_rate,
            ..Default::default()
        });

        let cap = config.history_size.max(20);
        Self {
            config,
            buffer_pool,
            conversion_buffer,
            ring_buffer,
            feature_extractor,
            event_detector: ParalinguisticEventDetector::new(),
            pitch_history: Vec::with_capacity(cap),
            f0_contour: Vec::with_capacity(F0_CONTOUR_CAPACITY),
            energy_history: Vec::with_capacity(cap),
            speech_energy_history: Vec::with_capacity(cap),
            energy_history_samples: Vec::with_capacity(cap),
            jitter_history: Vec::with_capacity(cap),
            shimmer_history: Vec::with_capacity(cap),
            hnr_history: Vec::with_capacity(cap),
            breathiness_history: Vec::with_capacity(cap),
            spectral_tilt_history: Vec::with_capacity(cap),
            f0_tremor_hz_history: Vec::with_capacity(cap),
            f0_tremor_depth_history: Vec::with_capacity(cap),
            frame_len: 0,
            speech_ms_done: 0,
            total_samples: 0,
            last_speech_ms: 0,
            is_in_speech: false,
            speech_start_ms: 0,
            analysis_count: 0,
            current_time_ms: 0,
            last_frame_ms: 0,
            ema_frame_dt_ms: 20.0,
        }
    }

    /// Process an Int16 audio frame (the format from LiveKit)
    ///
    /// This is the main entry point. Converts Int16 to Float32
    /// using pre-allocated buffers (zero allocation per frame).
    ///
    /// Returns prosody features if enough data is available.
    #[inline]
    pub fn process_frame_i16(&mut self, samples: &[i16], timestamp_ms: u64) -> Option<ProsodyResult> {
        let len = samples.len().min(self.config.max_frame_size);
        let f32_samples = self.conversion_buffer.convert_i16_to_f32(&samples[..len]);

        let mut temp_buffer = [0.0f32; 1024];
        let copy_len = f32_samples.len().min(1024);
        temp_buffer[..copy_len].copy_from_slice(&f32_samples[..copy_len]);

        self.process_frame_f32(&temp_buffer[..copy_len], timestamp_ms)
    }

    /// Process a Float32 audio frame
    ///
    /// Use this if you already have f32 samples.
    #[inline]
    pub fn process_frame_f32(&mut self, samples: &[f32], timestamp_ms: u64) -> Option<ProsodyResult> {
        if self.last_frame_ms > 0 && timestamp_ms > self.last_frame_ms {
            let dt = (timestamp_ms - self.last_frame_ms) as f32;
            if (5.0..=100.0).contains(&dt) {
                self.ema_frame_dt_ms = 0.8 * self.ema_frame_dt_ms + 0.2 * dt;
            }
        }
        self.last_frame_ms = timestamp_ms;
        self.current_time_ms = timestamp_ms;
        self.total_samples += samples.len() as u64;

        for &sample in samples {
            self.ring_buffer.push_overwrite(sample);
        }
        self.frame_len = samples.len();

        if self.ring_buffer.occupied_len() < self.config.window_size {
            return None;
        }

        let window = self.get_analysis_window();
        let frame_rate_hz = 1000.0 / self.ema_frame_dt_ms.max(5.0);
        let features = self.feature_extractor.extract_with_history(
            &window,
            timestamp_ms,
            &self.f0_contour,
            frame_rate_hz,
        );

        let paralinguistic_event = self.event_detector.process_frame(ParalinguisticFrameInput {
            pitch_hz: features.pitch.pitch_hz,
            pitch_confidence: features.pitch.confidence,
            energy_db: features.energy.db,
            is_speech: features.energy.is_speech,
            is_voiced: features.zcr.is_voiced,
            voice_quality: features.voice_quality,
            timestamp_ms,
        });

        self.update_state(&features);
        self.analysis_count += 1;

        Some(self.build_result(&features, paralinguistic_event))
    }

    /// Get full prosody features for end-of-utterance analysis
    pub fn get_full_features(&self) -> FullProsodyFeatures {
        let pitch_values: Vec<f32> = self
            .pitch_history
            .iter()
            .filter(|&&p| p > 0.0)
            .copied()
            .collect();

        let pitch_mean = FeatureExtractor::compute_mean(&pitch_values);
        let pitch_variance = FeatureExtractor::compute_variance(&pitch_values);
        let pitch_range = if pitch_values.is_empty() {
            0.0
        } else {
            pitch_values.iter().cloned().fold(f32::MIN, f32::max)
                - pitch_values.iter().cloned().fold(f32::MAX, f32::min)
        };

        let energy_pool = if self.speech_energy_history.is_empty() {
            self.energy_history.as_slice()
        } else {
            self.speech_energy_history.as_slice()
        };
        let energy_mean = FeatureExtractor::compute_mean(energy_pool);
        let energy_variance = FeatureExtractor::compute_variance(energy_pool);

        let duration_ms =
            (self.total_samples as f32 / self.config.sample_rate as f32 * 1000.0) as u64;

        let speech_duration = self.speech_ms_done
            + if self.is_in_speech {
                self.current_time_ms.saturating_sub(self.speech_start_ms)
            } else {
                0
            };
        let speaking_ratio = speech_duration as f32 / duration_ms.max(1) as f32;

        let pause_count = self.count_pauses();
        let speech_rate = self.estimate_speech_rate();

        let jitter = FeatureExtractor::compute_mean(&self.jitter_history);
        let shimmer = FeatureExtractor::compute_mean(&self.shimmer_history);
        let hnr_db = FeatureExtractor::compute_mean(&self.hnr_history);
        let breathiness = FeatureExtractor::compute_mean(&self.breathiness_history);
        let spectral_tilt_db = FeatureExtractor::compute_mean(&self.spectral_tilt_history);
        let f0_tremor_hz = FeatureExtractor::compute_mean(&self.f0_tremor_hz_history);
        let f0_tremor_depth = FeatureExtractor::compute_mean(&self.f0_tremor_depth_history);

        FullProsodyFeatures {
            pitch_mean,
            pitch_variance,
            pitch_range,
            energy_mean,
            energy_variance,
            speech_rate,
            duration_ms,
            speaking_ratio,
            pause_count,
            jitter,
            shimmer,
            hnr_db,
            f0_tremor_hz,
            f0_tremor_depth,
            breathiness,
            spectral_tilt_db,
            paralinguistic_events: self.event_detector.events().to_vec(),
        }
    }

    /// Reset processor state for reuse
    ///
    /// Buffers are cleared but not reallocated.
    pub fn reset(&mut self) {
        self.pitch_history.clear();
        self.f0_contour.clear();
        self.energy_history.clear();
        self.speech_energy_history.clear();
        self.energy_history_samples.clear();
        self.jitter_history.clear();
        self.shimmer_history.clear();
        self.hnr_history.clear();
        self.breathiness_history.clear();
        self.spectral_tilt_history.clear();
        self.f0_tremor_hz_history.clear();
        self.f0_tremor_depth_history.clear();
        self.event_detector.reset();
        self.frame_len = 0;
        self.speech_ms_done = 0;
        self.total_samples = 0;
        self.last_speech_ms = 0;
        self.is_in_speech = false;
        self.speech_start_ms = 0;
        self.analysis_count = 0;
        self.current_time_ms = 0;
        self.last_frame_ms = 0;
        self.ema_frame_dt_ms = 20.0;
        self.buffer_pool.reset();
        self.conversion_buffer.reset();

        let (_, mut cons) = self.ring_buffer.split_ref();
        while cons.try_pop().is_some() {}
    }

    /// Get processor statistics
    pub fn get_stats(&self) -> ProcessorStats {
        ProcessorStats {
            total_samples: self.total_samples,
            analysis_count: self.analysis_count,
            buffer_fill_level: self.ring_buffer.occupied_len() as f32
                / self.ring_buffer.capacity().get() as f32,
            is_in_speech: self.is_in_speech,
            current_silence_ms: if self.is_in_speech {
                0
            } else if self.last_speech_ms > 0 {
                self.current_time_ms.saturating_sub(self.last_speech_ms)
            } else {
                0
            },
        }
    }

    // ───────────────────────────────────────────────────────────────────────────
    // Private Methods
    // ───────────────────────────────────────────────────────────────────────────

    fn get_analysis_window(&self) -> Vec<f32> {
        let window_size = self.config.window_size;
        let occupied = self.ring_buffer.occupied_len();

        if occupied < window_size {
            return vec![0.0; window_size];
        }

        let (first, second) = self.ring_buffer.as_slices();
        let total = first.len() + second.len();
        let skip = total.saturating_sub(window_size);

        let mut window = Vec::with_capacity(window_size);

        if skip < first.len() {
            window.extend_from_slice(&first[skip..]);
            window.extend_from_slice(second);
        } else {
            let skip_in_second = skip - first.len();
            window.extend_from_slice(&second[skip_in_second..]);
        }

        window.truncate(window_size);
        window
    }

    fn push_bounded(buf: &mut Vec<f32>, val: f32, cap: usize) {
        buf.push(val);
        if buf.len() > cap {
            buf.remove(0);
        }
    }

    fn update_state(&mut self, features: &FrameFeatures) {
        let cap = self.config.history_size;

        if features.pitch.pitch_hz > 0.0 {
            Self::push_bounded(&mut self.pitch_history, features.pitch.pitch_hz, cap);
            Self::push_bounded(
                &mut self.f0_contour,
                features.pitch.pitch_hz,
                F0_CONTOUR_CAPACITY,
            );
            Self::push_bounded(&mut self.jitter_history, features.voice_quality.jitter, cap);
            Self::push_bounded(
                &mut self.shimmer_history,
                features.voice_quality.shimmer,
                cap,
            );
        }

        if features.energy.db > -60.0 {
            Self::push_bounded(&mut self.hnr_history, features.voice_quality.hnr_db, cap);
            Self::push_bounded(
                &mut self.breathiness_history,
                features.voice_quality.breathiness,
                cap,
            );
            Self::push_bounded(
                &mut self.spectral_tilt_history,
                features.voice_quality.spectral_tilt_db,
                cap,
            );
            if features.voice_quality.f0_tremor_depth > 0.0 {
                Self::push_bounded(
                    &mut self.f0_tremor_hz_history,
                    features.voice_quality.f0_tremor_hz,
                    cap,
                );
                Self::push_bounded(
                    &mut self.f0_tremor_depth_history,
                    features.voice_quality.f0_tremor_depth,
                    cap,
                );
            }
        }

        if features.energy.db > -50.0 || features.energy.is_speech {
            Self::push_bounded(&mut self.speech_energy_history, features.energy.db, cap);
        }

        self.energy_history.push(features.energy.db);
        self.energy_history_samples.push(self.frame_len);
        if self.energy_history.len() > cap {
            self.energy_history.remove(0);
            self.energy_history_samples.remove(0);
        }

        if features.energy.is_speech {
            if !self.is_in_speech {
                self.is_in_speech = true;
                self.speech_start_ms = features.timestamp_ms;
            }
            self.last_speech_ms = features.timestamp_ms;
        } else if self.is_in_speech {
            let silence_duration = features.timestamp_ms.saturating_sub(self.last_speech_ms);
            if silence_duration > 300 {
                self.is_in_speech = false;
                self.speech_ms_done += self.last_speech_ms.saturating_sub(self.speech_start_ms);
            }
        }
    }

    fn build_result(
        &self,
        features: &FrameFeatures,
        paralinguistic_event: Option<ParalinguisticEvent>,
    ) -> ProsodyResult {
        let silence_ms = if features.energy.is_speech {
            0
        } else if self.last_speech_ms > 0 {
            features.timestamp_ms.saturating_sub(self.last_speech_ms)
        } else {
            0
        };

        let energy_variance = if self.energy_history.len() >= 5 {
            FeatureExtractor::compute_variance(
                &self.energy_history[self.energy_history.len() - 5..],
            )
        } else {
            0.0
        };

        let vq = features.voice_quality;
        ProsodyResult {
            pitch_hz: features.pitch.pitch_hz,
            pitch_confidence: features.pitch.confidence,
            energy_db: features.energy.db,
            energy_variance,
            zcr: features.zcr.zcr,
            is_speech: features.energy.is_speech,
            is_voiced: features.zcr.is_voiced,
            silence_ms,
            pitch_trend: self.calculate_pitch_trend(),
            timestamp_ms: features.timestamp_ms,
            jitter: vq.jitter,
            shimmer: vq.shimmer,
            hnr_db: vq.hnr_db,
            f0_tremor_hz: vq.f0_tremor_hz,
            f0_tremor_depth: vq.f0_tremor_depth,
            breathiness: vq.breathiness,
            spectral_tilt_db: vq.spectral_tilt_db,
            paralinguistic_event,
        }
    }

    fn calculate_pitch_trend(&self) -> PitchTrend {
        if self.pitch_history.len() < 6 {
            return PitchTrend::Stable;
        }

        let recent = &self.pitch_history[self.pitch_history.len() - 3..];
        let older = &self.pitch_history[self.pitch_history.len() - 6..self.pitch_history.len() - 3];

        let recent_avg = FeatureExtractor::compute_mean(recent);
        let older_avg = FeatureExtractor::compute_mean(older);

        if older_avg < 0.01 {
            return PitchTrend::Stable;
        }

        let diff = (recent_avg - older_avg) / older_avg;

        if diff > 0.1 {
            PitchTrend::Rising
        } else if diff < -0.1 {
            PitchTrend::Falling
        } else {
            PitchTrend::Stable
        }
    }

    fn count_pauses(&self) -> u32 {
        let threshold = -40.0;
        let mut pauses = 0;
        let mut was_speech = false;

        for &energy in &self.energy_history {
            let is_speech = energy > threshold;
            if was_speech && !is_speech {
                pauses += 1;
            }
            was_speech = is_speech;
        }

        pauses
    }

    fn estimate_speech_rate(&self) -> f32 {
        let mut peaks = 0;

        for i in 1..self.energy_history.len().saturating_sub(1) {
            if self.energy_history[i] > self.energy_history[i - 1]
                && self.energy_history[i] > self.energy_history[i + 1]
            {
                peaks += 1;
            }
        }

        let history_samples: usize = self.energy_history_samples.iter().sum();
        let duration_sec = history_samples as f32 / self.config.sample_rate as f32;
        if duration_sec > 0.0 {
            peaks as f32 / duration_sec
        } else {
            0.0
        }
    }
}

/// Processor statistics
#[derive(Debug, Clone)]
pub struct ProcessorStats {
    pub total_samples: u64,
    pub analysis_count: u64,
    pub buffer_fill_level: f32,
    pub is_in_speech: bool,
    pub current_silence_ms: u64,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::paralinguistic_events::ParalinguisticEventKind;
    use std::f32::consts::PI;

    fn generate_sine_i16(freq: f32, sample_rate: u32, samples: usize) -> Vec<i16> {
        (0..samples)
            .map(|i| {
                let t = i as f32 / sample_rate as f32;
                (32767.0 * (2.0 * PI * freq * t).sin()) as i16
            })
            .collect()
    }

    /// Feed `secs` of `f(t)` in 20 ms frames, returning the last result.
    fn feed(
        p: &mut AudioProcessor,
        sr: u32,
        secs: f32,
        t0: f32,
        f: impl Fn(f32) -> f32,
    ) -> Option<ProsodyResult> {
        let frame = (sr / 50) as usize;
        let frames = (secs * 50.0) as usize;
        let mut last = None;
        for k in 0..frames {
            let start = t0 + k as f32 * 0.02;
            let buf: Vec<f32> = (0..frame)
                .map(|i| f(start + i as f32 / sr as f32))
                .collect();
            last = p
                .process_frame_f32(&buf, ((start + 0.02) * 1000.0) as u64)
                .or(last);
        }
        last
    }

    #[test]
    fn pitch_is_tracked_at_every_sample_rate() {
        for sr in [16_000u32, 24_000, 48_000] {
            let mut p = AudioProcessor::new(AudioProcessorConfig {
                sample_rate: sr,
                ..Default::default()
            });
            let r = feed(&mut p, sr, 0.5, 0.0, |t| {
                0.3 * (2.0 * PI * 150.0 * t).sin()
            })
            .unwrap();
            assert!((r.pitch_hz - 150.0).abs() < 8.0, "{sr} Hz: pitch {}", r.pitch_hz);
        }
    }

    #[test]
    fn speech_rate_counts_syllables_per_second() {
        let sr = 16_000;
        let mut p = AudioProcessor::new(AudioProcessorConfig {
            sample_rate: sr,
            ..Default::default()
        });
        feed(&mut p, sr, 5.0, 0.0, |t| {
            let env = 0.55 + 0.45 * (2.0 * PI * 5.0 * t).sin();
            0.3 * env * (2.0 * PI * 150.0 * t).sin()
        });
        let rate = p.get_full_features().speech_rate;
        assert!((3.0..=7.0).contains(&rate), "speech rate {rate}/s, expected about 5");
    }

    #[test]
    fn analysis_follows_the_live_audio_past_the_ring_buffer_length() {
        let sr = 16_000;
        let mut p = AudioProcessor::new(AudioProcessorConfig {
            sample_rate: sr,
            ..Default::default()
        });
        feed(&mut p, sr, 4.0, 0.0, |t| 0.3 * (2.0 * PI * 150.0 * t).sin());
        let r = feed(&mut p, sr, 1.0, 4.0, |_| 0.0).unwrap();
        assert!(r.energy_db < -60.0, "energy {} dB a second into silence", r.energy_db);
        assert!(!p.is_in_speech, "still in speech a second after the caller stopped");
    }

    #[test]
    fn speaking_ratio_counts_every_speech_segment() {
        let sr = 16_000;
        let mut p = AudioProcessor::new(AudioProcessorConfig {
            sample_rate: sr,
            ..Default::default()
        });
        let voice = |t: f32| 0.3 * (2.0 * PI * 150.0 * t).sin();
        feed(&mut p, sr, 1.0, 0.0, voice);
        feed(&mut p, sr, 1.0, 1.0, |_| 0.0);
        feed(&mut p, sr, 1.0, 2.0, voice);
        feed(&mut p, sr, 1.0, 3.0, |_| 0.0);
        let ratio = p.get_full_features().speaking_ratio;
        assert!(
            (0.35..=0.65).contains(&ratio),
            "speaking ratio {ratio}, expected about 0.5"
        );
    }

    #[test]
    fn full_features_produce_non_constant_acoustic_discrimination() {
        let sr = 16_000;
        // 1. Clean steady harmonic voice
        let mut clean_proc = AudioProcessor::new(AudioProcessorConfig {
            sample_rate: sr,
            ..Default::default()
        });
        feed(&mut clean_proc, sr, 1.0, 0.0, |t| {
            0.35 * (2.0 * PI * 165.0 * t).sin() + 0.12 * (2.0 * PI * 330.0 * t).sin()
        });
        let clean = clean_proc.get_full_features();

        // 2. Breathy, noisy, jittered, shimmered, 5 Hz tremor voiced PCM
        let mut rough_proc = AudioProcessor::new(AudioProcessorConfig {
            sample_rate: sr,
            ..Default::default()
        });
        let frame = (sr / 50) as usize;
        let mut phase = 0.0f32;
        let mut cycle_idx = 0usize;
        let mut state = 1337u32;
        let mut prev_noise = 0.0f32;
        for k in 0..50usize {
            let mut buf = Vec::with_capacity(frame);
            for i in 0..frame {
                let sample_idx = k * frame + i;
                let t = sample_idx as f32 / sr as f32;
                // 5 Hz physiological tremor + true cycle-by-cycle jitter & shimmer
                let tremor = 1.0 + 0.06 * (2.0 * PI * 5.0 * t).sin();
                let jitter_mod = if cycle_idx % 2 == 0 { 0.90 } else { 1.10 };
                let shimmer_mod = if cycle_idx % 2 == 0 { 0.58 } else { 1.0 };
                let freq = 165.0 * tremor / jitter_mod;
                state ^= state << 13;
                state ^= state >> 17;
                state ^= state << 5;
                let raw_n = (state as f32 / u32::MAX as f32) * 2.0 - 1.0;
                let hp_n = raw_n - 0.6 * prev_noise;
                prev_noise = raw_n;
                buf.push(0.32 * shimmer_mod * (phase.sin() + 0.25 * (2.0 * phase).sin()) + 0.07 * hp_n);
                phase += 2.0 * PI * freq / sr as f32;
                if phase >= 2.0 * PI {
                    phase -= 2.0 * PI;
                    cycle_idx += 1;
                }
            }
            rough_proc.process_frame_f32(&buf, ((k + 1) * 20) as u64);
        }
        let rough = rough_proc.get_full_features();

        // Verify non-constant real discrimination across all voice quality dimensions
        assert!(rough.jitter > clean.jitter + 0.03, "jitter: rough={} clean={}", rough.jitter, clean.jitter);
        assert!(rough.shimmer > clean.shimmer + 0.05, "shimmer: rough={} clean={}", rough.shimmer, clean.shimmer);
        assert!(rough.hnr_db < clean.hnr_db - 8.0, "hnr: rough={} clean={}", rough.hnr_db, clean.hnr_db);
        assert!(
            rough.breathiness > clean.breathiness + 0.15,
            "breathiness: rough={} clean={}",
            rough.breathiness,
            clean.breathiness
        );
        assert!(
            (rough.spectral_tilt_db - clean.spectral_tilt_db).abs() > 5.0,
            "tilt: rough={} clean={}",
            rough.spectral_tilt_db,
            clean.spectral_tilt_db
        );
        assert!(
            rough.f0_tremor_depth > clean.f0_tremor_depth + 0.02,
            "tremor: rough={} clean={}",
            rough.f0_tremor_depth,
            clean.f0_tremor_depth
        );
    }

    #[test]
    fn streaming_processor_detects_synthesized_sigh_pcm() {
        let sr = 16_000;
        let mut p = AudioProcessor::new(AudioProcessorConfig {
            sample_rate: sr,
            ..Default::default()
        });
        let frame = (sr / 50) as usize;
        let mut state = 9001u32;
        let mut prev = 0.0f32;
        // 500ms of high-frequency breathy exhalation noise at moderate speech level
        for k in 0..25usize {
            let mut buf = Vec::with_capacity(frame);
            for _ in 0..frame {
                state ^= state << 13;
                state ^= state >> 17;
                state ^= state << 5;
                let n = (state as f32 / u32::MAX as f32) * 2.0 - 1.0;
                let hp = n - 0.85 * prev;
                prev = n;
                buf.push(0.08 * hp);
            }
            p.process_frame_f32(&buf, ((k + 1) * 20) as u64);
        }
        let full = p.get_full_features();
        assert!(
            full.paralinguistic_events
                .iter()
                .any(|e| e.kind == ParalinguisticEventKind::Sigh),
            "expected streaming sigh event, got {:?}",
            full.paralinguistic_events
        );
    }

    #[test]
    fn test_processor_creation() {
        let processor = AudioProcessor::new(AudioProcessorConfig::default());
        let stats = processor.get_stats();
        assert_eq!(stats.total_samples, 0);
        assert_eq!(stats.analysis_count, 0);
    }

    #[test]
    fn test_process_frame() {
        let mut processor = AudioProcessor::new(AudioProcessorConfig::default());
        let samples = generate_sine_i16(200.0, 16000, 1024);
        let result = processor.process_frame_i16(&samples, 64);
        assert!(result.is_some());
        let prosody = result.unwrap();
        assert!(prosody.energy_db > -50.0);
    }

    #[test]
    fn test_multiple_frames() {
        let mut processor = AudioProcessor::new(AudioProcessorConfig::default());
        for i in 0..10 {
            let samples = generate_sine_i16(150.0, 16000, 512);
            let _ = processor.process_frame_i16(&samples, i * 32);
        }
        let stats = processor.get_stats();
        assert_eq!(stats.total_samples, 5120);
        assert!(stats.analysis_count > 0);
    }

    #[test]
    fn test_full_features() {
        let mut processor = AudioProcessor::new(AudioProcessorConfig::default());
        for i in 0..20 {
            let samples = generate_sine_i16(180.0, 16000, 512);
            let _ = processor.process_frame_i16(&samples, i * 32);
        }
        let full = processor.get_full_features();
        assert!(full.energy_mean > -100.0);
        assert!(full.duration_ms > 0);
    }

    #[test]
    fn test_energy_mean_ignores_leading_and_trailing_silence() {
        let mut processor = AudioProcessor::new(AudioProcessorConfig::default());
        let silence = vec![0i16; 512];
        let speech = generate_sine_i16(180.0, 16000, 512);
        // 30 silent frames + 15 active speech frames + 30 silent frames
        let mut ts = 0u64;
        for _ in 0..30 {
            let _ = processor.process_frame_i16(&silence, ts);
            ts += 32;
        }
        for _ in 0..15 {
            let _ = processor.process_frame_i16(&speech, ts);
            ts += 32;
        }
        for _ in 0..30 {
            let _ = processor.process_frame_i16(&silence, ts);
            ts += 32;
        }
        let full = processor.get_full_features();
        assert!(
            full.energy_mean > -25.0,
            "Active speech energy_mean should not be dragged into soft/whisper by silence, got {}",
            full.energy_mean
        );
    }

    #[test]
    fn test_reset() {
        let mut processor = AudioProcessor::new(AudioProcessorConfig::default());
        let samples = generate_sine_i16(200.0, 16000, 1024);
        let _ = processor.process_frame_i16(&samples, 0);
        processor.reset();
        let stats = processor.get_stats();
        assert_eq!(stats.total_samples, 0);
        assert_eq!(stats.analysis_count, 0);
        assert!(processor.get_full_features().paralinguistic_events.is_empty());
    }

    #[test]
    fn test_silence_detection() {
        let mut processor = AudioProcessor::new(AudioProcessorConfig::default());
        let silence: Vec<i16> = vec![0; 1024];
        let result = processor.process_frame_i16(&silence, 0);
        if let Some(prosody) = result {
            assert!(!prosody.is_speech);
        }
    }
}
