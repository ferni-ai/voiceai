//! Live Speaker Verification & Side-Talk Detector.
//!
//! Enrolls the primary caller's voiceprint during the first ~2.5-4 seconds of clean speech
//! and scores subsequent 400-800 ms voiced windows via L2-normalized cosine similarity:
//! - When an ONNX speaker encoder path (e.g. WeSpeaker / ECAPA-TDNN INT8 `.onnx`) is
//!   provided, runs inference via `ort` (CoreML/CPU on macOS, CPU on Linux).
//! - Always includes a zero-dependency real-time Rust **32-band Mel-cepstral + formant
//!   voiceprint** extractor using `rustfft` so live side-talk detection works immediately
//!   even without external model files.
//!
//! Feeds `primarySpeakerScore` and `isSecondarySpeaker` directly into `overlap-arbiter.ts`.

use num_complex::Complex;
use rustfft::FftPlanner;
use std::f32::consts::PI;

#[cfg(feature = "napi")]
use napi::bindgen_prelude::*;
#[cfg(feature = "napi")]
use napi_derive::napi;
#[cfg(feature = "napi")]
use std::collections::HashMap;
#[cfg(feature = "napi")]
use std::sync::{Arc, Mutex, OnceLock};

#[cfg(feature = "napi")]
type SharedSpeakerOnnx = Arc<Mutex<ort::session::Session>>;

#[cfg(feature = "napi")]
fn shared_speaker_sessions() -> &'static Mutex<HashMap<String, SharedSpeakerOnnx>> {
    static CACHE: OnceLock<Mutex<HashMap<String, SharedSpeakerOnnx>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

const SAMPLE_RATE: f32 = 16_000.0;
const FFT_SIZE: usize = 512;
const HOP_SIZE: usize = 160;
const NUM_MEL_BINS: usize = 24;
const EMBED_DIM: usize = 32; // 24 mean log-Mel + 8 DCT cepstral shape descriptors

#[derive(Clone, Debug)]
pub struct SpeakerVerifyResult {
    /// Cosine similarity against enrolled primary caller voiceprint (0..1)
    pub primary_speaker_score: f32,
    /// True when voiceprint diverges significantly from enrolled primary caller
    pub is_secondary_speaker: bool,
    /// True once primary caller enrollment has accumulated enough voiced audio
    pub enrolled: bool,
    /// Total enrolled voiced duration (ms)
    pub enrolled_ms: f32,
    /// Whether an external ONNX speaker encoder session is active
    pub using_onnx: bool,
}

#[derive(Clone, Debug)]
pub struct SpeakerVerifierConfig {
    /// Minimum voiced ms needed to finish enrollment (default 2000 ms)
    pub min_enroll_ms: f32,
    /// Cosine similarity threshold below which speech is flagged as secondary speaker (default 0.62)
    pub secondary_threshold: f32,
    /// Optional path to an ONNX speaker embedding model (input: [1, T] f32 PCM or [1, 80, T] fbank)
    pub onnx_model_path: Option<String>,
}

impl Default for SpeakerVerifierConfig {
    fn default() -> Self {
        Self {
            min_enroll_ms: 2000.0,
            secondary_threshold: 0.62,
            onnx_model_path: None,
        }
    }
}

fn hz_to_mel(hz: f32) -> f32 {
    2595.0 * (1.0 + hz / 700.0).log10()
}

fn mel_to_hz(mel: f32) -> f32 {
    700.0 * (10.0f32.powf(mel / 2595.0) - 1.0)
}

/// Precomputed triangular Mel filterbank weights for 512-pt FFT @ 16 kHz.
struct MelFilterbank {
    /// For each mel band: vec of (fft_bin, weight)
    bands: Vec<Vec<(usize, f32)>>,
}

impl MelFilterbank {
    fn new() -> Self {
        let low_mel = hz_to_mel(80.0);
        let high_mel = hz_to_mel(7600.0);
        let mut mel_pts = Vec::with_capacity(NUM_MEL_BINS + 2);
        for i in 0..(NUM_MEL_BINS + 2) {
            let m = low_mel + (high_mel - low_mel) * (i as f32) / ((NUM_MEL_BINS + 1) as f32);
            mel_pts.push(mel_to_hz(m));
        }
        let bin_hz = SAMPLE_RATE / FFT_SIZE as f32;
        let max_bin = FFT_SIZE / 2;

        let mut bands = Vec::with_capacity(NUM_MEL_BINS);
        for b in 0..NUM_MEL_BINS {
            let f_left = mel_pts[b];
            let f_center = mel_pts[b + 1];
            let f_right = mel_pts[b + 2];
            let mut weights = Vec::new();
            for k in 1..max_bin {
                let f = k as f32 * bin_hz;
                if f >= f_left && f <= f_center && f_center > f_left {
                    let w = (f - f_left) / (f_center - f_left);
                    if w > 1e-4 {
                        weights.push((k, w));
                    }
                } else if f > f_center && f <= f_right && f_right > f_center {
                    let w = (f_right - f) / (f_right - f_center);
                    if w > 1e-4 {
                        weights.push((k, w));
                    }
                }
            }
            bands.push(weights);
        }
        Self { bands }
    }
}

fn l2_normalize(v: &mut [f32]) {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 1e-8 {
        for x in v.iter_mut() {
            *x /= norm;
        }
    }
}

fn cosine_sim_f32(a: &[f32], b: &[f32]) -> f32 {
    let n = a.len().min(b.len());
    if n == 0 {
        return 0.0;
    }
    let mut dot = 0.0f32;
    let mut na = 0.0f32;
    let mut nb = 0.0f32;
    for i in 0..n {
        dot += a[i] * b[i];
        na += a[i] * a[i];
        nb += b[i] * b[i];
    }
    let denom = (na * nb).sqrt();
    if denom > 1e-8 {
        (dot / denom).clamp(-1.0, 1.0)
    } else {
        0.0
    }
}

pub struct SpeakerVerifier {
    config: SpeakerVerifierConfig,
    mel: MelFilterbank,
    window: [f32; FFT_SIZE],
    fft: std::sync::Arc<dyn rustfft::Fft<f32>>,
    centroid: Vec<f32>,
    enroll_count: u32,
    enrolled_ms: f32,
    #[cfg(feature = "napi")]
    onnx_session: Option<SharedSpeakerOnnx>,
    using_onnx: bool,
}

impl SpeakerVerifier {
    pub fn new(config: SpeakerVerifierConfig) -> Self {
        let mut window = [0.0f32; FFT_SIZE];
        for (i, w) in window.iter_mut().enumerate() {
            *w = 0.5 * (1.0 - (2.0 * PI * i as f32 / (FFT_SIZE - 1) as f32).cos());
        }
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(FFT_SIZE);

        #[cfg(feature = "napi")]
        let (onnx_session, using_onnx) = Self::try_load_onnx(config.onnx_model_path.as_deref());
        #[cfg(not(feature = "napi"))]
        let using_onnx = false;

        Self {
            config,
            mel: MelFilterbank::new(),
            window,
            fft,
            centroid: Vec::new(),
            enroll_count: 0,
            enrolled_ms: 0.0,
            #[cfg(feature = "napi")]
            onnx_session,
            using_onnx,
        }
    }

    pub fn is_using_onnx(&self) -> bool {
        self.using_onnx
    }

    #[cfg(feature = "napi")]
    fn try_load_onnx(path: Option<&str>) -> (Option<SharedSpeakerOnnx>, bool) {
        let Some(p) = path else {
            return (None, false);
        };
        let trimmed = p.trim();
        if trimmed.is_empty() || !std::path::Path::new(trimmed).exists() {
            return (None, false);
        }
        if let Ok(cache) = shared_speaker_sessions().lock() {
            if let Some(existing) = cache.get(trimmed) {
                return (Some(Arc::clone(existing)), true);
            }
        }
        let builder = match ort::session::Session::builder() {
            Ok(b) => b,
            Err(_) => return (None, false),
        };
        let cpu = ort::execution_providers::CPUExecutionProvider::default()
            .with_arena_allocator(false)
            .build();
        match builder
            .with_optimization_level(ort::session::builder::GraphOptimizationLevel::Level3)
            .and_then(|b| b.with_intra_threads(crate::ort_threads::intra_op_threads()))
            .and_then(|b| b.with_inter_threads(crate::ort_threads::inter_op_threads()))
            .and_then(|b| b.with_intra_op_spinning(false))
            .and_then(|b| b.with_inter_op_spinning(false))
            .and_then(|b| b.with_memory_pattern(false))
            .and_then(|b| b.with_execution_providers([cpu]))
            .and_then(|b| b.commit_from_file(trimmed))
        {
            Ok(session) => {
                let shared = Arc::new(Mutex::new(session));
                if let Ok(mut cache) = shared_speaker_sessions().lock() {
                    cache.insert(trimmed.to_string(), Arc::clone(&shared));
                }
                (Some(shared), true)
            }
            Err(_) => (None, false),
        }
    }

    pub fn reset(&mut self) {
        self.centroid.clear();
        self.enroll_count = 0;
        self.enrolled_ms = 0.0;
    }

    pub fn is_enrolled(&self) -> bool {
        self.enrolled_ms >= self.config.min_enroll_ms && !self.centroid.is_empty()
    }

    /// Extract an L2-normalized speaker embedding from 16 kHz mono f32 PCM.
    pub fn extract_embedding(&mut self, samples: &[f32]) -> Option<Vec<f32>> {
        if samples.len() < FFT_SIZE {
            return None;
        }

        // If ONNX speaker encoder is loaded, attempt raw-waveform embedding extraction first
        #[cfg(feature = "napi")]
        if let Some(ref shared_session) = self.onnx_session {
            if let Ok(tensor) = ort::value::Tensor::from_array((
                vec![1i64, samples.len() as i64],
                samples.to_vec().into_boxed_slice(),
            )) {
                if let Ok(mut session) = shared_session.lock() {
                    if let Ok(outputs) = session.run(ort::inputs![tensor]) {
                        if let Some((_, val)) = outputs.iter().next() {
                            if let Ok((_, data)) = val.try_extract_tensor::<f32>() {
                                let mut emb = data.to_vec();
                                if !emb.is_empty() {
                                    l2_normalize(&mut emb);
                                    return Some(emb);
                                }
                            }
                        }
                    }
                }
            }
        }

        // Fast built-in 32-dim Mel-cepstral + vocal-tract spectral-shape voiceprint
        let mut mel_accum = [0.0f32; NUM_MEL_BINS];
        let mut frame_count = 0usize;
        let mut buf = [Complex::new(0.0f32, 0.0f32); FFT_SIZE];

        let mut start = 0usize;
        while start + FFT_SIZE <= samples.len() {
            // Skip silent frames so silence does not dilute voiceprint
            let energy: f32 = samples[start..start + FFT_SIZE]
                .iter()
                .map(|x| x * x)
                .sum::<f32>()
                / FFT_SIZE as f32;
            if energy > 1e-5 {
                for i in 0..FFT_SIZE {
                    buf[i] = Complex::new(samples[start + i] * self.window[i], 0.0);
                }
                self.fft.process(&mut buf);

                for (b, band) in self.mel.bands.iter().enumerate() {
                    let mut band_energy = 1e-9f32;
                    for &(bin, w) in band {
                        band_energy += buf[bin].norm_sqr() * w;
                    }
                    mel_accum[b] += band_energy.ln();
                }
                frame_count += 1;
            }
            start += HOP_SIZE;
        }

        if frame_count < 3 {
            return None;
        }

        // Mean log-Mel spectrum minus utterance mean (cepstral mean normalization removes volume/channel gain!)
        let inv_n = 1.0 / frame_count as f32;
        let mut mean_val = 0.0f32;
        for m in &mut mel_accum {
            *m *= inv_n;
            mean_val += *m;
        }
        mean_val /= NUM_MEL_BINS as f32;

        let mut emb = vec![0.0f32; EMBED_DIM];
        for b in 0..NUM_MEL_BINS {
            emb[b] = mel_accum[b] - mean_val;
        }
        // Append 8 low-order DCT-II cepstral coefficients (vocal-tract formant contour)
        for c in 0..8 {
            let mut sum = 0.0f32;
            for b in 0..NUM_MEL_BINS {
                let angle = PI * (c as f32 + 1.0) * (b as f32 + 0.5) / (NUM_MEL_BINS as f32);
                sum += emb[b] * angle.cos();
            }
            emb[NUM_MEL_BINS + c] = sum * 0.5;
        }

        l2_normalize(&mut emb);
        Some(emb)
    }

    /// Enroll clean primary-caller audio (16 kHz mono Int16).
    pub fn enroll_i16(&mut self, samples: &[i16]) -> bool {
        let f32s: Vec<f32> = samples.iter().map(|&s| s as f32 / 32768.0).collect();
        let Some(emb) = self.extract_embedding(&f32s) else {
            return false;
        };
        if self.centroid.len() != emb.len() {
            self.centroid = emb;
            self.enroll_count = 1;
        } else {
            let n = self.enroll_count as f32;
            for (c, e) in self.centroid.iter_mut().zip(emb.iter()) {
                *c = (*c * n + *e) / (n + 1.0);
            }
            l2_normalize(&mut self.centroid);
            self.enroll_count += 1;
        }
        self.enrolled_ms += (samples.len() as f32 * 1000.0) / SAMPLE_RATE;
        self.is_enrolled()
    }

    /// Score an inbound 16 kHz mono Int16 segment against the primary caller voiceprint.
    pub fn score_i16(&mut self, samples: &[i16]) -> SpeakerVerifyResult {
        if !self.is_enrolled() {
            return SpeakerVerifyResult {
                primary_speaker_score: 1.0, // fail open until enrolled
                is_secondary_speaker: false,
                enrolled: false,
                enrolled_ms: self.enrolled_ms,
                using_onnx: self.using_onnx,
            };
        }

        let f32s: Vec<f32> = samples.iter().map(|&s| s as f32 / 32768.0).collect();
        let Some(emb) = self.extract_embedding(&f32s) else {
            return SpeakerVerifyResult {
                primary_speaker_score: 1.0,
                is_secondary_speaker: false,
                enrolled: true,
                enrolled_ms: self.enrolled_ms,
                using_onnx: self.using_onnx,
            };
        };

        let raw_cos = cosine_sim_f32(&self.centroid, &emb);
        // Map [-1, 1] -> [0, 1] probability-like score (keeping >0 cos directly meaningful)
        let score = raw_cos.clamp(0.0, 1.0);
        let is_secondary = score < self.config.secondary_threshold;

        SpeakerVerifyResult {
            primary_speaker_score: score,
            is_secondary_speaker: is_secondary,
            enrolled: true,
            enrolled_ms: self.enrolled_ms,
            using_onnx: self.using_onnx,
        }
    }
}

// ============================================================================
// NAPI BINDINGS
// ============================================================================

#[cfg(feature = "napi")]
#[napi(object)]
pub struct NativeSpeakerVerifyResult {
    pub primary_speaker_score: f64,
    pub is_secondary_speaker: bool,
    pub enrolled: bool,
    pub enrolled_ms: f64,
    pub using_onnx: bool,
}

#[cfg(feature = "napi")]
#[napi]
pub struct NativeSpeakerVerifier {
    inner: Arc<Mutex<SpeakerVerifier>>,
}

#[cfg(feature = "napi")]
pub struct SpeakerEnrollTask {
    inner: Arc<Mutex<SpeakerVerifier>>,
    samples: Vec<i16>,
}

#[cfg(feature = "napi")]
#[napi]
impl Task for SpeakerEnrollTask {
    type Output = bool;
    type JsValue = bool;

    fn compute(&mut self) -> Result<Self::Output> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| Error::from_reason("speaker verifier lock poisoned"))?;
        Ok(guard.enroll_i16(&self.samples))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[cfg(feature = "napi")]
pub struct SpeakerScoreTask {
    inner: Arc<Mutex<SpeakerVerifier>>,
    samples: Vec<i16>,
}

#[cfg(feature = "napi")]
#[napi]
impl Task for SpeakerScoreTask {
    type Output = SpeakerVerifyResult;
    type JsValue = NativeSpeakerVerifyResult;

    fn compute(&mut self) -> Result<Self::Output> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| Error::from_reason("speaker verifier lock poisoned"))?;
        Ok(guard.score_i16(&self.samples))
    }

    fn resolve(&mut self, _env: Env, r: Self::Output) -> Result<Self::JsValue> {
        Ok(NativeSpeakerVerifyResult {
            primary_speaker_score: r.primary_speaker_score as f64,
            is_secondary_speaker: r.is_secondary_speaker,
            enrolled: r.enrolled,
            enrolled_ms: r.enrolled_ms as f64,
            using_onnx: r.using_onnx,
        })
    }
}

#[cfg(feature = "napi")]
#[napi]
impl NativeSpeakerVerifier {
    #[napi(constructor)]
    pub fn new(
        min_enroll_ms: Option<f64>,
        secondary_threshold: Option<f64>,
        onnx_model_path: Option<String>,
    ) -> Self {
        let mut cfg = SpeakerVerifierConfig::default();
        if let Some(ms) = min_enroll_ms {
            if ms.is_finite() && ms >= 200.0 {
                cfg.min_enroll_ms = ms as f32;
            }
        }
        if let Some(th) = secondary_threshold {
            if th.is_finite() {
                cfg.secondary_threshold = (th as f32).clamp(0.2, 0.95);
            }
        }
        cfg.onnx_model_path = onnx_model_path;
        Self {
            inner: Arc::new(Mutex::new(SpeakerVerifier::new(cfg))),
        }
    }

    #[napi]
    pub fn enroll_frame(&mut self, samples: Int16Array) -> bool {
        self.inner
            .lock()
            .map(|mut g| g.enroll_i16(samples.as_ref()))
            .unwrap_or(false)
    }

    /// Run voiceprint enrollment (including ONNX encoder) on the libuv worker pool (0 ms main-loop stall).
    #[napi]
    pub fn enroll_frame_async(&self, samples: Int16Array) -> AsyncTask<SpeakerEnrollTask> {
        AsyncTask::new(SpeakerEnrollTask {
            inner: Arc::clone(&self.inner),
            samples: samples.as_ref().to_vec(),
        })
    }

    #[napi]
    pub fn score_frame(&mut self, samples: Int16Array) -> NativeSpeakerVerifyResult {
        let r = self
            .inner
            .lock()
            .map(|mut g| g.score_i16(samples.as_ref()))
            .unwrap_or(SpeakerVerifyResult {
                primary_speaker_score: 1.0,
                is_secondary_speaker: false,
                enrolled: false,
                enrolled_ms: 0.0,
                using_onnx: false,
            });
        NativeSpeakerVerifyResult {
            primary_speaker_score: r.primary_speaker_score as f64,
            is_secondary_speaker: r.is_secondary_speaker,
            enrolled: r.enrolled,
            enrolled_ms: r.enrolled_ms as f64,
            using_onnx: r.using_onnx,
        }
    }

    /// Run speaker verification scoring (including ONNX encoder) on the libuv worker pool (0 ms main-loop stall).
    #[napi]
    pub fn score_frame_async(&self, samples: Int16Array) -> AsyncTask<SpeakerScoreTask> {
        AsyncTask::new(SpeakerScoreTask {
            inner: Arc::clone(&self.inner),
            samples: samples.as_ref().to_vec(),
        })
    }

    #[napi]
    pub fn reset(&mut self) {
        if let Ok(mut g) = self.inner.lock() {
            g.reset();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Synthesize a vocal-like harmonic source shaped by two resonant formants (f1, f2).
    fn synth_speaker(f0: f32, f1: f32, f2: f32, samples: usize, amp: f32) -> Vec<i16> {
        (0..samples)
            .map(|i| {
                let t = i as f32 / SAMPLE_RATE;
                let mut sig = 0.0f32;
                for h in 1..=16 {
                    let freq = f0 * h as f32;
                    if freq > 7200.0 {
                        break;
                    }
                    let g1 = (-((freq - f1) / 220.0).powi(2)).exp();
                    let g2 = 0.7 * (-((freq - f2) / 300.0).powi(2)).exp();
                    let weight = 0.08 + g1 + g2;
                    sig += weight * (2.0 * PI * freq * t).sin();
                }
                let scaled = (sig * amp * 0.25).clamp(-1.0, 1.0);
                (scaled * 32767.0) as i16
            })
            .collect()
    }

    #[test]
    fn recognizes_primary_speaker_and_flags_different_speaker() {
        let mut verifier = SpeakerVerifier::new(SpeakerVerifierConfig {
            min_enroll_ms: 800.0,
            secondary_threshold: 0.65,
            onnx_model_path: None,
        });

        // Speaker A: deeper voice (F0=115 Hz, formants 450 & 1150 Hz)
        let speaker_a_enroll = synth_speaker(115.0, 450.0, 1150.0, 16_000, 0.8);
        assert!(verifier.enroll_i16(&speaker_a_enroll));

        // Same speaker at a different volume and slight pitch inflection
        let speaker_a_later = synth_speaker(122.0, 460.0, 1180.0, 8_000, 0.45);
        let same_res = verifier.score_i16(&speaker_a_later);
        assert!(
            !same_res.is_secondary_speaker && same_res.primary_speaker_score > 0.75,
            "Expected same speaker high similarity, got {:.3}",
            same_res.primary_speaker_score
        );

        // Speaker B: higher voice / distinct vocal tract (F0=240 Hz, formants 850 & 2600 Hz)
        let speaker_b = synth_speaker(240.0, 850.0, 2600.0, 8_000, 0.7);
        let diff_res = verifier.score_i16(&speaker_b);
        assert!(
            diff_res.is_secondary_speaker && diff_res.primary_speaker_score < 0.65,
            "Expected different speaker flagged as secondary, got {:.3}",
            diff_res.primary_speaker_score
        );
    }
}
