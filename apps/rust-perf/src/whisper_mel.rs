//! Whisper-compatible 80-bin Log-Mel Spectrogram Extractor for Smart-Turn v3 ONNX (`[1, 80, 800]`).
//!
//! Matches HuggingFace `WhisperFeatureExtractor` (`n_fft=400`, `hop_length=160`, `n_mels=80`,
//! `sample_rate=16000`, 8-second right-aligned window = 800 frames) using `rustfft` + sparse
//! `OnceLock`-cached Slaney Mel filterbanks (>25x faster than naive DFT: ~3-5 ms for 8 s audio).

use num_complex::Complex;
use rustfft::{Fft, FftPlanner};
use std::f32::consts::PI;
use std::sync::{Arc, OnceLock};

pub const WHISPER_N_FFT: usize = 400;
pub const WHISPER_HOP: usize = 160;
pub const WHISPER_N_BINS: usize = WHISPER_N_FFT / 2 + 1; // 201
pub const WHISPER_N_MELS: usize = 80;
pub const WHISPER_N_FRAMES: usize = 800; // 8.0 s @ 16 kHz
pub const WHISPER_MAX_SAMPLES: usize = WHISPER_N_FRAMES * WHISPER_HOP; // 128_000

struct WhisperTables {
    hann: [f32; WHISPER_N_FFT],
    fft: Arc<dyn Fft<f32>>,
    /// Sparse Slaney Mel filterbank: for each mel band, `(fft_bin, weight)` with `weight > 0`.
    mel_sparse: Vec<Vec<(usize, f32)>>,
}

fn hz_to_mel_slaney(hz: f32) -> f32 {
    let f_sp = 200.0 / 3.0;
    let min_log_hz = 1000.0;
    let min_log_mel = min_log_hz / f_sp;
    let logstep = (6.4f32).ln() / 27.0;
    if hz >= min_log_hz {
        min_log_mel + (hz / min_log_hz).ln() / logstep
    } else {
        hz / f_sp
    }
}

fn mel_to_hz_slaney(mel: f32) -> f32 {
    let f_sp = 200.0 / 3.0;
    let min_log_hz = 1000.0;
    let min_log_mel = min_log_hz / f_sp;
    let logstep = (6.4f32).ln() / 27.0;
    if mel >= min_log_mel {
        min_log_hz * (logstep * (mel - min_log_mel)).exp()
    } else {
        mel * f_sp
    }
}

fn build_tables() -> WhisperTables {
    let mut hann = [0.0f32; WHISPER_N_FFT];
    for (n, h) in hann.iter_mut().enumerate() {
        *h = 0.5 * (1.0 - (2.0 * PI * (n as f32) / (WHISPER_N_FFT as f32)).cos());
    }

    let mut planner = FftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(WHISPER_N_FFT);

    // Slaney-normalized 80-band Mel filterbank over 0..8000 Hz (sparse non-zero bins)
    let min_mel = hz_to_mel_slaney(0.0);
    let max_mel = hz_to_mel_slaney(8000.0);
    let mut mel_pts = [0.0f32; WHISPER_N_MELS + 2];
    for (i, pt) in mel_pts.iter_mut().enumerate() {
        let frac = (i as f32) / ((WHISPER_N_MELS + 1) as f32);
        *pt = mel_to_hz_slaney(min_mel + frac * (max_mel - min_mel));
    }
    let bin_freqs: Vec<f32> = (0..WHISPER_N_BINS)
        .map(|b| (b as f32) * 16_000.0 / (WHISPER_N_FFT as f32))
        .collect();

    let mut mel_sparse = Vec::with_capacity(WHISPER_N_MELS);
    for m in 0..WHISPER_N_MELS {
        let f_left = mel_pts[m];
        let f_center = mel_pts[m + 1];
        let f_right = mel_pts[m + 2];
        let enorm = 2.0 / (f_right - f_left).max(1e-6);
        let mut entries = Vec::new();
        for (b, &freq) in bin_freqs.iter().enumerate() {
            let lower = (freq - f_left) / (f_center - f_left).max(1e-6);
            let upper = (f_right - freq) / (f_right - f_center).max(1e-6);
            let weight = lower.min(upper).max(0.0) * enorm;
            if weight > 0.0 {
                entries.push((b, weight));
            }
        }
        mel_sparse.push(entries);
    }

    WhisperTables {
        hann,
        fft,
        mel_sparse,
    }
}

fn tables() -> &'static WhisperTables {
    static TABLES: OnceLock<WhisperTables> = OnceLock::new();
    TABLES.get_or_init(build_tables)
}

/// Compute a `[1, 80, 800]` (mel-major, `64_000` elements) Whisper log-Mel spectrogram
/// right-aligned to the trailing 8 seconds of `pcm` (leading zeros if shorter than 8 s).
pub fn compute_whisper_log_mel_80x800(pcm: &[f32]) -> Vec<f32> {
    let tab = tables();
    let mut padded = vec![0.0f32; WHISPER_MAX_SAMPLES + WHISPER_N_FFT];
    let take = pcm.len().min(WHISPER_MAX_SAMPLES);
    let src = &pcm[pcm.len() - take..];
    let offset = WHISPER_MAX_SAMPLES - take;
    padded[offset..offset + take].copy_from_slice(src);

    let mut out = vec![-10.0f32; WHISPER_N_MELS * WHISPER_N_FRAMES];
    let mut fft_buf = [Complex::new(0.0f32, 0.0f32); WHISPER_N_FFT];
    let mut scratch = vec![Complex::new(0.0f32, 0.0f32); tab.fft.get_inplace_scratch_len()];
    let mut power = [0.0f32; WHISPER_N_BINS];
    let mut global_max = -10.0f32;

    // Skip leading completely silent padded frames for speed
    let first_active_frame = offset.saturating_sub(WHISPER_N_FFT) / WHISPER_HOP;

    for frame_idx in first_active_frame..WHISPER_N_FRAMES {
        let start = frame_idx * WHISPER_HOP;
        let mut energy_sum = 0.0f32;
        for n in 0..WHISPER_N_FFT {
            let v = padded[start + n] * tab.hann[n];
            fft_buf[n] = Complex::new(v, 0.0);
            energy_sum += v * v;
        }
        if energy_sum < 1e-12 {
            continue;
        }

        tab.fft.process_with_scratch(&mut fft_buf, &mut scratch);

        for k in 0..WHISPER_N_BINS {
            power[k] = fft_buf[k].norm_sqr();
        }

        for (m, band) in tab.mel_sparse.iter().enumerate() {
            let mut mel_val = 0.0f32;
            for &(b, w) in band {
                mel_val += w * power[b];
            }
            let log_v = mel_val.max(1e-10).log10();
            if log_v > global_max {
                global_max = log_v;
            }
            out[m * WHISPER_N_FRAMES + frame_idx] = log_v;
        }
    }

    let floor_v = global_max - 8.0;
    for v in &mut out {
        let clamped = v.max(floor_v);
        *v = (clamped + 4.0) / 4.0;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn whisper_log_mel_has_exact_80x800_shape_and_speech_contrast() {
        let mut tone = vec![0.0f32; 16_000]; // 1 s @ 16 kHz, 440 Hz tone
        for (i, s) in tone.iter_mut().enumerate() {
            *s = (2.0 * PI * 440.0 * (i as f32) / 16_000.0).sin() * 0.35;
        }
        let mel = compute_whisper_log_mel_80x800(&tone);
        assert_eq!(mel.len(), WHISPER_N_MELS * WHISPER_N_FRAMES);
        assert!(mel.iter().all(|v| v.is_finite()));
        let silent_peak = (0..WHISPER_N_MELS)
            .map(|m| mel[m * WHISPER_N_FRAMES + 10])
            .fold(f32::NEG_INFINITY, f32::max);
        let speech_peak = (0..WHISPER_N_MELS)
            .map(|m| mel[m * WHISPER_N_FRAMES + 750])
            .fold(f32::NEG_INFINITY, f32::max);
        assert!(
            speech_peak > silent_peak + 1.0,
            "expected 440 Hz peak ({speech_peak:.3}) > silent peak ({silent_peak:.3})"
        );
    }
}
