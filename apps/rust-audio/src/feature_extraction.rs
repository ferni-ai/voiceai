//! Audio Feature Extraction
//!
//! Provides real-time extraction of prosody and paralinguistic acoustic features:
//! - Pitch estimation via autocorrelation with parabolic refinement
//! - Energy calculation (RMS and dB)
//! - Zero crossing rate (ZCR)
//! - Real voice quality DSP: local jitter, local shimmer, Harmonics-to-Noise Ratio
//!   (HNR dB), F0 tremor (3-8 Hz modulation), breathiness, and spectral tilt (dB)
//!
//! Optimized for low-latency operation.

use std::f32::consts::PI;

use crate::fft;

/// Pitch estimation result
#[derive(Debug, Clone, Copy, Default)]
pub struct PitchResult {
    /// Estimated pitch in Hz (0 if no voiced speech detected)
    pub pitch_hz: f32,
    /// Confidence of pitch estimate (0-1)
    pub confidence: f32,
}

/// Energy analysis result
#[derive(Debug, Clone, Copy, Default)]
pub struct EnergyResult {
    /// RMS energy (linear scale)
    pub rms: f32,
    /// Energy in decibels
    pub db: f32,
    /// Is above speech threshold?
    pub is_speech: bool,
}

/// Zero crossing rate result
#[derive(Debug, Clone, Copy, Default)]
pub struct ZcrResult {
    /// Zero crossing rate (0-1)
    pub zcr: f32,
    /// Is voiced speech (low ZCR)?
    pub is_voiced: bool,
}

/// Real acoustic voice quality features extracted via DSP.
#[derive(Debug, Clone, Copy, Default)]
pub struct VoiceQualityFeatures {
    /// Local cycle-to-cycle pitch period perturbation (0..1)
    pub jitter: f32,
    /// Local cycle-to-cycle amplitude perturbation (0..1)
    pub shimmer: f32,
    /// Harmonics-to-Noise Ratio in dB ([-10, 40])
    pub hnr_db: f32,
    /// Dominant F0 tremor modulation frequency in 3-8 Hz band (0 if none)
    pub f0_tremor_hz: f32,
    /// Normalized F0 tremor modulation depth (0..1)
    pub f0_tremor_depth: f32,
    /// Acoustic breathiness index (0..1, combining HNR deficit and HF aspiration)
    pub breathiness: f32,
    /// Spectral tilt in dB: high-band (1.5-4 kHz) minus low-band (80-1000 Hz)
    pub spectral_tilt_db: f32,
}

/// Combined prosody features from a single frame
#[derive(Debug, Clone, Default)]
pub struct FrameFeatures {
    pub pitch: PitchResult,
    pub energy: EnergyResult,
    pub zcr: ZcrResult,
    pub voice_quality: VoiceQualityFeatures,
    pub timestamp_ms: u64,
}

/// Configuration for feature extraction
#[derive(Debug, Clone)]
pub struct FeatureConfig {
    /// Sample rate in Hz
    pub sample_rate: u32,
    /// Minimum pitch to detect (Hz)
    pub min_pitch: f32,
    /// Maximum pitch to detect (Hz)
    pub max_pitch: f32,
    /// Energy threshold for speech detection (dB)
    pub speech_threshold_db: f32,
    /// ZCR threshold for voiced/unvoiced distinction
    pub zcr_voiced_max: f32,
    /// Minimum confidence for valid pitch
    pub min_pitch_confidence: f32,
}

impl Default for FeatureConfig {
    fn default() -> Self {
        Self {
            sample_rate: 16000,
            min_pitch: 50.0,   // 50 Hz (low male voice)
            max_pitch: 400.0,  // 400 Hz (high female voice)
            speech_threshold_db: -40.0,
            zcr_voiced_max: 0.3,
            min_pitch_confidence: 0.3,
        }
    }
}

/// Feature extractor for real-time audio analysis
pub struct FeatureExtractor {
    config: FeatureConfig,
    /// Pre-computed values for autocorrelation
    min_lag: usize,
    max_lag: usize,
}

impl FeatureExtractor {
    /// Create a new feature extractor
    pub fn new(config: FeatureConfig) -> Self {
        let min_lag = (config.sample_rate as f32 / config.max_pitch) as usize;
        let max_lag = (config.sample_rate as f32 / config.min_pitch) as usize;

        Self {
            config,
            min_lag,
            max_lag,
        }
    }

    /// Extract all features from an audio frame (without F0 history).
    #[inline]
    pub fn extract(&self, samples: &[f32], timestamp_ms: u64) -> FrameFeatures {
        self.extract_with_history(samples, timestamp_ms, &[], 50.0)
    }

    /// Extract all features including F0 tremor over recent pitch contour.
    #[inline]
    pub fn extract_with_history(
        &self,
        samples: &[f32],
        timestamp_ms: u64,
        f0_history: &[f32],
        frame_rate_hz: f32,
    ) -> FrameFeatures {
        let energy = self.compute_energy(samples);
        let zcr = self.compute_zcr(samples);
        let pitch = if energy.is_speech && zcr.is_voiced {
            self.estimate_pitch(samples)
        } else {
            PitchResult::default()
        };
        let voice_quality = if energy.db > -60.0 {
            self.extract_voice_quality(samples, pitch, f0_history, frame_rate_hz)
        } else {
            VoiceQualityFeatures::default()
        };

        FrameFeatures {
            pitch,
            energy,
            zcr,
            voice_quality,
            timestamp_ms,
        }
    }

    /// Compute energy (RMS and dB)
    #[inline]
    pub fn compute_energy(&self, samples: &[f32]) -> EnergyResult {
        if samples.is_empty() {
            return EnergyResult::default();
        }

        // RMS calculation
        let sum_sq: f32 = samples.iter().map(|&s| s * s).sum();
        let rms = (sum_sq / samples.len() as f32).sqrt();

        // Convert to dB (with floor to avoid -inf)
        let db = 20.0 * rms.max(1e-10).log10();

        EnergyResult {
            rms,
            db,
            is_speech: db > self.config.speech_threshold_db,
        }
    }

    /// Compute zero crossing rate
    #[inline]
    pub fn compute_zcr(&self, samples: &[f32]) -> ZcrResult {
        if samples.len() < 2 {
            return ZcrResult::default();
        }

        let mut crossings = 0u32;
        for i in 1..samples.len() {
            if (samples[i] >= 0.0 && samples[i - 1] < 0.0)
                || (samples[i] < 0.0 && samples[i - 1] >= 0.0)
            {
                crossings += 1;
            }
        }

        let zcr = crossings as f32 / (samples.len() - 1) as f32;

        ZcrResult {
            zcr,
            is_voiced: zcr < self.config.zcr_voiced_max,
        }
    }

    /// Estimate pitch using autocorrelation with parabolic peak interpolation.
    #[inline]
    pub fn estimate_pitch(&self, samples: &[f32]) -> PitchResult {
        let n = samples.len();
        if n < self.max_lag * 2 {
            return PitchResult::default();
        }

        // Compute autocorrelation at lag 0 for normalization
        let r0: f32 = samples.iter().map(|&s| s * s).sum();
        if r0 < 1e-10 {
            return PitchResult::default();
        }

        // Search for peaks in valid pitch range, preferring the shortest-lag strong peak
        // (Boersma/Praat octave-cost guard) so alternating jitter/shimmer cycles don't
        // cause subharmonic octave-halving errors.
        let search_max = self.max_lag.min(n / 2);
        if search_max <= self.min_lag {
            return PitchResult::default();
        }
        let len = search_max - self.min_lag;
        let mut corrs = Vec::with_capacity(len);
        let mut max_correlation = 0.0f32;
        let mut best_lag = 0usize;

        for lag in self.min_lag..search_max {
            let mut correlation = 0.0f32;
            for i in 0..(n - lag) {
                correlation += samples[i] * samples[i + lag];
            }
            corrs.push(correlation);
            if correlation > max_correlation {
                max_correlation = correlation;
                best_lag = lag;
            }
        }

        // Prefer first local maximum reaching >= 75% of global max (avoids 2*T subharmonic lock).
        let threshold = max_correlation * 0.75;
        for idx in 1..len.saturating_sub(1) {
            let c = corrs[idx];
            if c >= threshold && c >= corrs[idx - 1] && c >= corrs[idx + 1] {
                best_lag = self.min_lag + idx;
                max_correlation = c;
                break;
            }
        }

        if best_lag == 0 {
            return PitchResult::default();
        }

        // Calculate confidence (normalized by overlapping segment energy)
        let confidence = (max_correlation / r0).min(1.0);
        if confidence < self.config.min_pitch_confidence {
            return PitchResult::default();
        }

        // Parabolic refinement around best_lag for sub-sample pitch accuracy
        let refined_lag = if best_lag > self.min_lag && best_lag + 1 < search_max {
            let r_prev = autocorr_at(samples, best_lag - 1);
            let r_next = autocorr_at(samples, best_lag + 1);
            let denom = r_prev - 2.0 * max_correlation + r_next;
            if denom.abs() > 1e-9 {
                let delta = (0.5 * (r_prev - r_next) / denom).clamp(-0.5, 0.5);
                best_lag as f32 + delta
            } else {
                best_lag as f32
            }
        } else {
            best_lag as f32
        };

        // Convert lag to frequency
        let pitch_hz = self.config.sample_rate as f32 / refined_lag;

        // Sanity check
        if pitch_hz < self.config.min_pitch || pitch_hz > self.config.max_pitch {
            return PitchResult::default();
        }

        PitchResult {
            pitch_hz,
            confidence,
        }
    }

    /// Extract real acoustic voice quality metrics:
    /// jitter, shimmer, HNR (dB), F0 tremor (Hz & depth), breathiness, spectral tilt (dB).
    pub fn extract_voice_quality(
        &self,
        samples: &[f32],
        pitch: PitchResult,
        f0_history: &[f32],
        frame_rate_hz: f32,
    ) -> VoiceQualityFeatures {
        if samples.len() < 64 {
            return VoiceQualityFeatures::default();
        }

        let (jitter, shimmer) = if pitch.pitch_hz >= self.config.min_pitch {
            compute_jitter_and_shimmer(samples, self.config.sample_rate, pitch.pitch_hz)
        } else {
            (0.0, 0.0)
        };

        let hnr_db = compute_hnr_db(
            samples,
            self.config.sample_rate,
            pitch.pitch_hz,
            self.min_lag,
            self.max_lag,
        );

        let (spectral_tilt_db, hf_aspiration_ratio) =
            compute_spectral_tilt_and_aspiration(samples, self.config.sample_rate);

        // Combine HNR deficit and high-frequency aspiration energy into a [0, 1] breathiness index.
        let hnr_deficit = ((20.0 - hnr_db) / 26.0).clamp(0.0, 1.0);
        let breathiness = (0.65 * hnr_deficit + 0.35 * hf_aspiration_ratio).clamp(0.0, 1.0);

        let (f0_tremor_hz, f0_tremor_depth) = compute_f0_tremor(f0_history, frame_rate_hz);

        VoiceQualityFeatures {
            jitter,
            shimmer,
            hnr_db,
            f0_tremor_hz,
            f0_tremor_depth,
            breathiness,
            spectral_tilt_db,
        }
    }

    /// Compute variance of a sequence of values
    #[inline]
    pub fn compute_variance(values: &[f32]) -> f32 {
        if values.len() < 2 {
            return 0.0;
        }

        let mean: f32 = values.iter().sum::<f32>() / values.len() as f32;
        let variance: f32 =
            values.iter().map(|&v| (v - mean).powi(2)).sum::<f32>() / values.len() as f32;
        variance
    }

    /// Compute mean of a sequence of values
    #[inline]
    pub fn compute_mean(values: &[f32]) -> f32 {
        if values.is_empty() {
            return 0.0;
        }
        values.iter().sum::<f32>() / values.len() as f32
    }
}

#[inline]
fn autocorr_at(samples: &[f32], lag: usize) -> f32 {
    let n = samples.len();
    let mut sum = 0.0f32;
    for i in 0..(n - lag) {
        sum += samples[i] * samples[i + lag];
    }
    sum
}

/// Compute local jitter (cycle-to-cycle period perturbation) and local shimmer
/// (cycle-to-cycle peak-to-peak amplitude perturbation) using parabolic peak localization.
fn compute_jitter_and_shimmer(samples: &[f32], sample_rate: u32, pitch_hz: f32) -> (f32, f32) {
    let period = sample_rate as f32 / pitch_hz;
    if period < 4.0 || (samples.len() as f32) < period * 2.5 {
        return (0.0, 0.0);
    }

    let mut peak_positions: Vec<f32> = Vec::with_capacity(24);
    let mut cycle_amplitudes: Vec<f32> = Vec::with_capacity(24);

    // Locate first strong positive peak in the initial period.
    let init_end = (period.ceil() as usize).min(samples.len().saturating_sub(2));
    if init_end < 2 {
        return (0.0, 0.0);
    }
    let mut best_idx = 1usize;
    let mut best_val = samples[1];
    for (idx, &val) in samples.iter().enumerate().take(init_end).skip(1) {
        if val > best_val {
            best_val = val;
            best_idx = idx;
        }
    }
    peak_positions.push(parabolic_peak_pos(samples, best_idx));

    // Step forward cycle-by-cycle within +/- 35% of the expected pitch period.
    let search_half = (period * 0.35).max(3.0);
    let mut cursor = peak_positions[0];
    while (cursor + period + search_half) < (samples.len().saturating_sub(1) as f32) {
        let expected = cursor + period;
        let lo = (expected - search_half).max(1.0).floor() as usize;
        let hi = (expected + search_half)
            .min((samples.len() - 2) as f32)
            .ceil() as usize;
        if lo >= hi {
            break;
        }

        let mut p_idx = lo;
        let mut p_val = samples[lo];
        for (idx, &val) in samples.iter().enumerate().take(hi + 1).skip(lo) {
            if val > p_val {
                p_val = val;
                p_idx = idx;
            }
        }
        let refined = parabolic_peak_pos(samples, p_idx);

        // Measure peak-to-peak amplitude across the cycle [prev_peak .. curr_peak].
        let seg_start = (cursor.floor() as usize).min(samples.len() - 1);
        let seg_end = (refined.ceil() as usize).min(samples.len() - 1);
        if seg_end > seg_start {
            let mut seg_max = f32::MIN;
            let mut seg_min = f32::MAX;
            for &s in &samples[seg_start..=seg_end] {
                if s > seg_max {
                    seg_max = s;
                }
                if s < seg_min {
                    seg_min = s;
                }
            }
            cycle_amplitudes.push((seg_max - seg_min).max(1e-6));
        }

        peak_positions.push(refined);
        cursor = refined;
    }

    let jitter = if peak_positions.len() >= 3 {
        let periods: Vec<f32> = peak_positions
            .windows(2)
            .map(|w| (w[1] - w[0]).max(1.0))
            .collect();
        let mean_t = periods.iter().sum::<f32>() / periods.len() as f32;
        if mean_t > 0.0 && periods.len() >= 2 {
            let diff_sum: f32 = periods.windows(2).map(|w| (w[1] - w[0]).abs()).sum();
            (diff_sum / (periods.len() - 1) as f32 / mean_t).clamp(0.0, 1.0)
        } else {
            0.0
        }
    } else {
        0.0
    };

    let shimmer = if cycle_amplitudes.len() >= 2 {
        let mean_a = cycle_amplitudes.iter().sum::<f32>() / cycle_amplitudes.len() as f32;
        if mean_a > 1e-6 {
            let diff_sum: f32 = cycle_amplitudes
                .windows(2)
                .map(|w| (w[1] - w[0]).abs())
                .sum();
            (diff_sum / (cycle_amplitudes.len() - 1) as f32 / mean_a).clamp(0.0, 1.0)
        } else {
            0.0
        }
    } else {
        0.0
    };

    (jitter, shimmer)
}

#[inline]
fn parabolic_peak_pos(samples: &[f32], idx: usize) -> f32 {
    if idx == 0 || idx + 1 >= samples.len() {
        return idx as f32;
    }
    let y0 = samples[idx - 1];
    let y1 = samples[idx];
    let y2 = samples[idx + 1];
    let denom = y0 - 2.0 * y1 + y2;
    if denom.abs() < 1e-9 {
        return idx as f32;
    }
    idx as f32 + (0.5 * (y0 - y2) / denom).clamp(-0.5, 0.5)
}

/// Compute Harmonics-to-Noise Ratio (dB) via normalized autocorrelation peak
/// with sub-sample parabolic interpolation around the pitch lag.
fn compute_hnr_db(
    samples: &[f32],
    sample_rate: u32,
    pitch_hz: f32,
    min_lag: usize,
    max_lag: usize,
) -> f32 {
    let n = samples.len();
    let search_max = max_lag.min(n / 2);
    if search_max <= min_lag + 1 {
        return 0.0;
    }

    let normalized_corr = |lag: usize| -> f32 {
        let len = n - lag;
        let mut dot = 0.0f32;
        let mut e1 = 0.0f32;
        let mut e2 = 0.0f32;
        for i in 0..len {
            let a = samples[i];
            let b = samples[i + lag];
            dot += a * b;
            e1 += a * a;
            e2 += b * b;
        }
        let denom = (e1 * e2).sqrt();
        if denom > 1e-12 {
            (dot / denom).clamp(-1.0, 1.0)
        } else {
            0.0
        }
    };

    let (lo, hi) = if pitch_hz >= 50.0 {
        let target = (sample_rate as f32 / pitch_hz).round() as usize;
        let span = (target / 6).max(3);
        (
            target.saturating_sub(span).max(min_lag),
            (target + span).min(search_max - 1),
        )
    } else {
        (min_lag, search_max - 1)
    };

    let mut best_lag = lo;
    let mut best_r = -1.0f32;
    for lag in lo..=hi {
        let r = normalized_corr(lag);
        if r > best_r {
            best_r = r;
            best_lag = lag;
        }
    }

    // Parabolic interpolation of correlation peak height so non-integer periods reach true HNR.
    let peak_r = if best_lag > min_lag && best_lag + 1 < search_max {
        let r_prev = normalized_corr(best_lag - 1);
        let r_next = normalized_corr(best_lag + 1);
        let denom = r_prev - 2.0 * best_r + r_next;
        if denom < -1e-9 {
            let delta = (0.5 * (r_prev - r_next) / denom).clamp(-0.5, 0.5);
            (best_r - 0.25 * (r_prev - r_next) * delta).clamp(0.0, 0.9999)
        } else {
            best_r.clamp(0.0, 0.9999)
        }
    } else {
        best_r.clamp(0.0, 0.9999)
    };

    if peak_r <= 0.001 {
        return -10.0;
    }
    let ratio = peak_r / (1.0 - peak_r).max(1e-4);
    (10.0 * ratio.log10()).clamp(-10.0, 40.0)
}

/// Compute spectral tilt (dB difference between 1.5-4 kHz and 80-1000 Hz)
/// and high-frequency aspiration ratio (2.5-6 kHz / (80-1000 Hz + 2.5-6 kHz)).
fn compute_spectral_tilt_and_aspiration(samples: &[f32], sample_rate: u32) -> (f32, f32) {
    let windowed = fft::apply_hanning_window(samples);
    let (re, im) = fft::fft(&windowed);
    let fft_size = re.len();
    let mags = fft::get_magnitude_spectrum(&re, &im);
    let bin_hz = sample_rate as f32 / fft_size as f32;

    let mut low_power = 0.0f32;
    let mut high_power = 0.0f32;
    let mut aspiration_power = 0.0f32;

    for (i, &mag) in mags.iter().enumerate() {
        let freq = i as f32 * bin_hz;
        let p = mag * mag;
        if (80.0..=1000.0).contains(&freq) {
            low_power += p;
        }
        if (1500.0..=4000.0).contains(&freq) {
            high_power += p;
        }
        if (2500.0..=6000.0).contains(&freq) {
            aspiration_power += p;
        }
    }

    let tilt_db = (10.0 * ((high_power + 1e-12) / (low_power + 1e-12)).log10()).clamp(-40.0, 20.0);
    let hf_ratio = (aspiration_power / (low_power + aspiration_power + 1e-12)).clamp(0.0, 1.0);
    (tilt_db, hf_ratio)
}

/// Estimate vocal F0 tremor in the 3-8 Hz physiological modulation band via
/// direct DFT over the detrended voiced F0 contour.
fn compute_f0_tremor(f0_history: &[f32], frame_rate_hz: f32) -> (f32, f32) {
    let voiced: Vec<f32> = f0_history.iter().copied().filter(|&f| f > 50.0).collect();
    if voiced.len() < 12 || frame_rate_hz <= 0.0 {
        return (0.0, 0.0);
    }

    let n = voiced.len() as f32;
    let mean = voiced.iter().sum::<f32>() / n;
    if mean < 50.0 {
        return (0.0, 0.0);
    }

    // Remove linear trend so steady pitch glides do not masquerade as tremor.
    let centered: Vec<f32> = voiced.iter().map(|&f| (f - mean) / mean).collect();
    let mut best_freq = 0.0f32;
    let mut best_amp = 0.0f32;

    // Scan 3.0 Hz to 8.0 Hz in 0.25 Hz increments.
    let mut freq = 3.0f32;
    while freq <= 8.0 {
        let mut re = 0.0f32;
        let mut im = 0.0f32;
        let omega = 2.0 * PI * freq / frame_rate_hz;
        for (k, &x) in centered.iter().enumerate() {
            let angle = omega * k as f32;
            re += x * angle.cos();
            im -= x * angle.sin();
        }
        let amp = (2.0 * (re * re + im * im).sqrt()) / n;
        if amp > best_amp {
            best_amp = amp;
            best_freq = freq;
        }
        freq += 0.25;
    }

    if best_amp < 0.012 {
        (0.0, 0.0)
    } else {
        (best_freq, best_amp.clamp(0.0, 1.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::PI;

    fn generate_sine_wave(freq: f32, sample_rate: u32, duration_samples: usize) -> Vec<f32> {
        (0..duration_samples)
            .map(|i| (2.0 * PI * freq * i as f32 / sample_rate as f32).sin())
            .collect()
    }

    fn generate_harmonic_voice(freq: f32, sample_rate: u32, samples: usize) -> Vec<f32> {
        (0..samples)
            .map(|i| {
                let t = i as f32 / sample_rate as f32;
                0.55 * (2.0 * PI * freq * t).sin()
                    + 0.25 * (2.0 * PI * 2.0 * freq * t).sin()
                    + 0.12 * (2.0 * PI * 3.0 * freq * t).sin()
            })
            .collect()
    }

    /// Deterministic xorshift32 noise generator in [-1, 1] for reproducible PCM tests.
    fn deterministic_noise(len: usize, seed: u32) -> Vec<f32> {
        let mut state = seed.max(1);
        (0..len)
            .map(|_| {
                state ^= state << 13;
                state ^= state >> 17;
                state ^= state << 5;
                (state as f32 / u32::MAX as f32) * 2.0 - 1.0
            })
            .collect()
    }

    #[test]
    fn test_energy_calculation() {
        let extractor = FeatureExtractor::new(FeatureConfig::default());

        // Silence
        let silence: Vec<f32> = vec![0.0; 512];
        let energy = extractor.compute_energy(&silence);
        assert!(!energy.is_speech);

        // Full amplitude sine
        let sine = generate_sine_wave(440.0, 16000, 512);
        let energy = extractor.compute_energy(&sine);
        assert!(energy.is_speech);
        assert!(energy.rms > 0.5);
    }

    #[test]
    fn test_zcr_calculation() {
        let extractor = FeatureExtractor::new(FeatureConfig::default());

        // Low frequency = low ZCR (voiced)
        let low_freq = generate_sine_wave(100.0, 16000, 512);
        let zcr = extractor.compute_zcr(&low_freq);
        assert!(zcr.is_voiced);

        // High frequency = high ZCR (unvoiced-like)
        let high_freq = generate_sine_wave(4000.0, 16000, 512);
        let zcr_high = extractor.compute_zcr(&high_freq);
        assert!(zcr_high.zcr > zcr.zcr);
    }

    #[test]
    fn test_pitch_estimation() {
        let extractor = FeatureExtractor::new(FeatureConfig::default());

        // Generate 200 Hz sine wave
        let sine_200 = generate_sine_wave(200.0, 16000, 1024);
        let pitch = extractor.estimate_pitch(&sine_200);

        // Should be close to 200 Hz (within 2%)
        assert!(pitch.pitch_hz > 196.0 && pitch.pitch_hz < 204.0);
        assert!(pitch.confidence > 0.5);
    }

    #[test]
    fn test_full_extraction() {
        let extractor = FeatureExtractor::new(FeatureConfig::default());

        let sine = generate_sine_wave(150.0, 16000, 1024);
        let features = extractor.extract(&sine, 1000);

        assert!(features.energy.is_speech);
        assert!(features.zcr.is_voiced);
        assert!(features.pitch.pitch_hz > 0.0);
        assert_eq!(features.timestamp_ms, 1000);
        assert!(features.voice_quality.hnr_db > 15.0);
    }

    #[test]
    fn test_variance_calculation() {
        let values = vec![1.0, 2.0, 3.0, 4.0, 5.0];
        let variance = FeatureExtractor::compute_variance(&values);
        assert!((variance - 2.0).abs() < 0.01); // Variance of 1-5 is 2.0
    }

    #[test]
    fn discriminates_clean_harmonic_vs_jittered_and_shimmered_pcm() {
        let sr = 16_000u32;
        let extractor = FeatureExtractor::new(FeatureConfig {
            sample_rate: sr,
            ..Default::default()
        });
        let clean = generate_harmonic_voice(160.0, sr, 2048);
        let clean_feat = extractor.extract(&clean, 100);

        // Build true cycle-by-cycle quasi-random period-perturbed + amplitude-perturbed PCM
        let mut perturbed = Vec::with_capacity(2048);
        let cycle_offsets = [0.91f32, 1.07, 0.95, 1.10, 0.89, 1.04, 1.08, 0.92];
        let amp_scales = [0.70f32, 0.98, 0.76, 0.96, 0.68, 0.94, 0.82, 0.95];
        let mut phase = 0.0f32;
        let mut cycle_idx = 0usize;
        for _ in 0..2048 {
            let inst_freq = 160.0 / cycle_offsets[cycle_idx % cycle_offsets.len()];
            let amp = amp_scales[cycle_idx % amp_scales.len()];
            perturbed.push(amp * (phase.sin() + 0.3 * (2.0 * phase).sin()));
            phase += 2.0 * PI * inst_freq / sr as f32;
            if phase >= 2.0 * PI {
                phase -= 2.0 * PI;
                cycle_idx += 1;
            }
        }
        let pert_feat = extractor.extract(&perturbed, 200);

        assert!(
            clean_feat.voice_quality.jitter < 0.01,
            "clean jitter should be near zero, got {}",
            clean_feat.voice_quality.jitter
        );
        assert!(
            pert_feat.voice_quality.jitter > clean_feat.voice_quality.jitter + 0.04,
            "perturbed jitter {} should significantly exceed clean {}",
            pert_feat.voice_quality.jitter,
            clean_feat.voice_quality.jitter
        );
        assert!(
            clean_feat.voice_quality.shimmer < 0.02,
            "clean shimmer should be near zero, got {}",
            clean_feat.voice_quality.shimmer
        );
        assert!(
            pert_feat.voice_quality.shimmer > clean_feat.voice_quality.shimmer + 0.10,
            "perturbed shimmer {} should significantly exceed clean {}",
            pert_feat.voice_quality.shimmer,
            clean_feat.voice_quality.shimmer
        );
    }

    #[test]
    fn discriminates_clean_harmonic_vs_breathy_noisy_pcm() {
        let sr = 16_000u32;
        let extractor = FeatureExtractor::new(FeatureConfig {
            sample_rate: sr,
            ..Default::default()
        });
        let clean = generate_harmonic_voice(170.0, sr, 2048);
        let noise = deterministic_noise(2048, 42);
        // Breathy voice: weak fundamental + high-pass aspiration noise
        let breathy: Vec<f32> = (0..2048)
            .map(|i| {
                let hp_noise = if i > 0 { noise[i] - noise[i - 1] } else { noise[i] };
                0.22 * clean[i] + 0.32 * hp_noise
            })
            .collect();

        let clean_vq = extractor.extract(&clean, 100).voice_quality;
        let breathy_vq = extractor.extract(&breathy, 200).voice_quality;

        assert!(
            clean_vq.hnr_db > 18.0,
            "clean HNR should be high, got {}",
            clean_vq.hnr_db
        );
        assert!(
            breathy_vq.hnr_db < clean_vq.hnr_db - 10.0,
            "breathy HNR {} should be far below clean {}",
            breathy_vq.hnr_db,
            clean_vq.hnr_db
        );
        assert!(
            breathy_vq.breathiness > clean_vq.breathiness + 0.30,
            "breathy {} should far exceed clean {}",
            breathy_vq.breathiness,
            clean_vq.breathiness
        );
        assert!(
            breathy_vq.spectral_tilt_db > clean_vq.spectral_tilt_db + 8.0,
            "breathy high-frequency aspiration tilt {} should differ from harmonic tilt {}",
            breathy_vq.spectral_tilt_db,
            clean_vq.spectral_tilt_db
        );
    }

    #[test]
    fn detects_physiological_f0_tremor_band() {
        let extractor = FeatureExtractor::new(FeatureConfig::default());
        let samples = generate_harmonic_voice(180.0, 16_000, 1024);

        // 50 Hz frame rate, 5.5 Hz tremor on 180 Hz F0 (+/- 8% depth)
        let tremor_f0: Vec<f32> = (0..50)
            .map(|k| 180.0 * (1.0 + 0.08 * (2.0 * PI * 5.5 * k as f32 / 50.0).sin()))
            .collect();
        let steady_f0: Vec<f32> = vec![180.0; 50];

        let tremor_vq = extractor
            .extract_with_history(&samples, 1000, &tremor_f0, 50.0)
            .voice_quality;
        let steady_vq = extractor
            .extract_with_history(&samples, 1000, &steady_f0, 50.0)
            .voice_quality;

        assert!(
            (tremor_vq.f0_tremor_hz - 5.5).abs() <= 0.5,
            "expected ~5.5 Hz tremor, got {}",
            tremor_vq.f0_tremor_hz
        );
        assert!(
            tremor_vq.f0_tremor_depth > 0.05,
            "expected tremor depth > 0.05, got {}",
            tremor_vq.f0_tremor_depth
        );
        assert!(
            steady_vq.f0_tremor_depth < 0.015,
            "expected steady voice tremor depth ~0, got {}",
            steady_vq.f0_tremor_depth
        );
    }
}
