//! Sub-Band Frequency-Domain NLMS Acoustic Echo Canceller & Double-Talk Gate.
//!
//! Replaces broadband JS envelope correlation (`GateV0`) with a real frequency-domain
//! adaptive echo canceller + spectral-coherence double-talk detector in Rust:
//! - Tracks up to 800 ms of outbound reference audio (room TTS + backchannel clips)
//! - Locks onto bulk acoustic lag via envelope cross-correlation with hysteresis
//! - Runs a partitioned-block frequency-domain NLMS filter across 4 partitions (64 ms
//!   local acoustic impulse response around the locked bulk lag) using 256-point STFT
//! - Computes sub-band coherence to freeze adaptation during double-talk so the caller's
//!   voice is never cancelled when interrupting Ferni
//! - Applies gentle Wiener residual echo suppression only during single-talk echo
//! - Outputs both echo-cleaned PCM (`Int16Array`) for VAD/STT and a continuous
//!   genuine-caller probability (`p_genuine` in 0..1) for barge-in arbitration.
//!
//! Zero external crates beyond `crate::fft`. Safe on any input length (never panics).

use crate::fft::fft;
use napi::bindgen_prelude::*;
use napi_derive::napi;
use std::f32::consts::PI;

const SAMPLE_RATE: usize = 16_000;
const HOP_SIZE: usize = 160; // 10 ms at 16 kHz
const FFT_SIZE: usize = 512; // 32 ms window (power of 2)
const NUM_BINS: usize = FFT_SIZE / 2 + 1; // 257 complex bins (DC..Nyquist)
const NUM_PARTITIONS: usize = 6; // 6 x 10 ms = 60 ms local impulse tail around bulk lag
const MAX_LAG_HOPS: usize = 80; // 800 ms max bulk echo lag
const REF_RING_SAMPLES: usize = SAMPLE_RATE * 2; // 2 s reference sample ring
const ENV_HIST: usize = 200; // 2 s of 10 ms envelopes
const ACTIVE_DB: f32 = -50.0;
const FLOOR_DB: f32 = -80.0;

#[inline]
fn to_db(mean_sq: f32) -> f32 {
    if mean_sq > 1e-8 {
        10.0 * mean_sq.log10()
    } else {
        FLOOR_DB
    }
}

/// Complex bin (re, im).
#[derive(Clone, Copy, Default)]
struct Complex {
    re: f32,
    im: f32,
}

impl Complex {
    #[inline]
    fn add(self, o: Self) -> Self {
        Self {
            re: self.re + o.re,
            im: self.im + o.im,
        }
    }
    #[inline]
    fn sub(self, o: Self) -> Self {
        Self {
            re: self.re - o.re,
            im: self.im - o.im,
        }
    }
    #[inline]
    fn mul(self, o: Self) -> Self {
        Self {
            re: self.re * o.re - self.im * o.im,
            im: self.re * o.im + self.im * o.re,
        }
    }
    #[inline]
    fn conj(self) -> Self {
        Self {
            re: self.re,
            im: -self.im,
        }
    }
    #[inline]
    fn norm_sq(self) -> f32 {
        self.re * self.re + self.im * self.im
    }
    #[inline]
    fn scale(self, s: f32) -> Self {
        Self {
            re: self.re * s,
            im: self.im * s,
        }
    }
}

/// Inverse FFT for a conjugate-symmetric spectrum of length `FFT_SIZE` using `crate::fft::fft`.
/// Uses the identity `IFFT(X) = conj(FFT(conj(X))) / N`, exploiting real-only FFT via
/// separate real/imag transforms so we reuse the existing SIMD FFT cache cleanly.
fn irfft_512(bins: &[Complex; NUM_BINS], out: &mut [f32; FFT_SIZE]) {
    // Reconstruct full conjugate-symmetric spectrum X[0..N]
    // For real output x[n]: x[n] = (1/N) * sum_{k=0}^{N-1} (Re(X[k])*cos(2pi kn/N) - Im(X[k])*sin(2pi kn/N))
    // Notice Re(FFT(re_seq))[n] = sum_k re_seq[k] * cos(2pi kn/N)
    // and    Im(FFT(im_seq))[n] = -sum_k im_seq[k] * sin(2pi kn/N)
    // Therefore x[n] = (Re(FFT(re_full))[n] + Im(FFT(im_full))[n]) / N !
    let mut re_full = [0.0f32; FFT_SIZE];
    let mut im_full = [0.0f32; FFT_SIZE];
    re_full[0] = bins[0].re;
    im_full[0] = bins[0].im;
    for k in 1..(FFT_SIZE / 2) {
        re_full[k] = bins[k].re;
        im_full[k] = bins[k].im;
        re_full[FFT_SIZE - k] = bins[k].re;
        im_full[FFT_SIZE - k] = -bins[k].im;
    }
    re_full[FFT_SIZE / 2] = bins[FFT_SIZE / 2].re;
    im_full[FFT_SIZE / 2] = 0.0;

    let (fft_re_r, _) = fft(&re_full);
    let (_, fft_im_i) = fft(&im_full);
    let inv_n = 1.0 / (FFT_SIZE as f32);
    for i in 0..FFT_SIZE {
        out[i] = (fft_re_r[i] + fft_im_i[i]) * inv_n;
    }
}

fn rfft_512(input: &[f32; FFT_SIZE]) -> [Complex; NUM_BINS] {
    let (re, im) = fft(input);
    let mut out = [Complex::default(); NUM_BINS];
    for k in 0..NUM_BINS {
        out[k] = Complex {
            re: re[k],
            im: im[k],
        };
    }
    out
}

/// Configuration for the sub-band AEC & double-talk detector.
#[derive(Clone, Debug)]
pub struct SubbandAecConfig {
    /// NLMS adaptation step size (0.05..0.5, default 0.25)
    pub step_size: f32,
    /// Double-talk coherence threshold above which adaptation freezes (default 0.45)
    pub double_talk_threshold: f32,
    /// Minimum suppression floor in linear gain during pure echo (default 0.08 ~ -22 dB)
    pub suppression_floor: f32,
    /// Route preset aggression multiplier (1.0 = default, 1.3 = speakerphone, 0.6 = headset)
    pub aggression: f32,
}

impl Default for SubbandAecConfig {
    fn default() -> Self {
        Self {
            step_size: 0.25,
            double_talk_threshold: 0.45,
            suppression_floor: 0.08,
            aggression: 1.0,
        }
    }
}

/// Per-frame output from `SubbandAec::process_mic_frame`.
#[derive(Clone, Debug)]
pub struct AecFrameResult {
    pub cleaned_pcm: Vec<i16>,
    pub p_genuine: f32,
    pub echo_return_loss_db: f32,
    pub lag_ms: Option<f32>,
    pub lock_conf: f32,
    pub is_double_talk: bool,
    pub ref_active: bool,
    pub would_suppress: bool,
}

/// Stateful sub-band frequency-domain NLMS echo canceller and double-talk detector.
pub struct SubbandAec {
    config: SubbandAecConfig,
    /// Precomputed Hann window (512 samples)
    window: [f32; FFT_SIZE],
    /// Overlap-add normalization gain per hop
    ola_norm: f32,

    /// Circular sample ring of outbound reference audio at 16 kHz
    ref_ring: Vec<f32>,
    ref_write_pos: usize,
    ref_total_samples: usize,
    /// Number of 10 ms mic hops elapsed since the last `push_reference_i16` call.
    /// Prevents `ref_active` from latching permanently on the final tail of a finished reply.
    hops_since_ref_push: usize,

    /// Pending mic samples not yet forming a full 160-sample hop
    mic_accum: Vec<f32>,
    /// Sliding 512-sample mic analysis buffer
    mic_window_buf: [f32; FFT_SIZE],
    /// Sliding 512-sample overlap-add synthesis tail
    ola_tail: [f32; FFT_SIZE],

    /// Reference & mic 10 ms RMS envelopes in dB for bulk lag locking
    ref_env_db: [f32; ENV_HIST],
    mic_env_db: [f32; ENV_HIST],
    hop_count: usize,
    lag_hops: i32,
    candidate_lag: i32,
    candidate_runs: u32,
    lock_conf: f32,

    /// Partitioned-block frequency-domain reference history [partition][bin]
    x_hist: [[Complex; NUM_BINS]; NUM_PARTITIONS],
    /// Adaptive filter weights [partition][bin]
    weights: [[Complex; NUM_BINS]; NUM_PARTITIONS],
    /// Per-bin smoothed power estimates for NLMS normalization & coherence
    px_smooth: [f32; NUM_BINS],
    pe_smooth: [f32; NUM_BINS],
    py_smooth: [f32; NUM_BINS],
    /// Cross-spectrum smoothed between mic and estimated echo (for coherence)
    s_my_smooth: [Complex; NUM_BINS],
    pm_smooth: [f32; NUM_BINS],

    /// Smoothed metrics
    erle_db_smooth: f32,
    p_genuine_smooth: f32,
    noise_floor_db: f32,
}

impl SubbandAec {
    pub fn new(config: SubbandAecConfig) -> Self {
        let mut window = [0.0f32; FFT_SIZE];
        for (i, w) in window.iter_mut().enumerate() {
            // Sqrt-Hann analysis/synthesis window for smooth WOLA reconstruction
            let h = 0.5 * (1.0 - (2.0 * PI * i as f32 / FFT_SIZE as f32).cos());
            *w = h.sqrt();
        }
        // Sum of squared sqrt-Hann shifted by HOP_SIZE=160 across FFT_SIZE=512 is 512 / (2 * 160) = 1.6
        let ola_norm = (2.0 * HOP_SIZE as f32) / (FFT_SIZE as f32);

        Self {
            config,
            window,
            ola_norm,
            ref_ring: vec![0.0; REF_RING_SAMPLES],
            ref_write_pos: 0,
            ref_total_samples: 0,
            hops_since_ref_push: usize::MAX / 2,
            mic_accum: Vec::with_capacity(HOP_SIZE * 4),
            mic_window_buf: [0.0; FFT_SIZE],
            ola_tail: [0.0; FFT_SIZE],
            ref_env_db: [FLOOR_DB; ENV_HIST],
            mic_env_db: [FLOOR_DB; ENV_HIST],
            hop_count: 0,
            lag_hops: -1,
            candidate_lag: -1,
            candidate_runs: 0,
            lock_conf: 0.0,
            x_hist: [[Complex::default(); NUM_BINS]; NUM_PARTITIONS],
            weights: [[Complex::default(); NUM_BINS]; NUM_PARTITIONS],
            px_smooth: [1e-4; NUM_BINS],
            pe_smooth: [1e-4; NUM_BINS],
            py_smooth: [1e-4; NUM_BINS],
            s_my_smooth: [Complex::default(); NUM_BINS],
            pm_smooth: [1e-4; NUM_BINS],
            erle_db_smooth: 0.0,
            p_genuine_smooth: 1.0,
            noise_floor_db: -65.0,
        }
    }

    pub fn set_aggression(&mut self, aggression: f32) {
        if aggression.is_finite() {
            self.config.aggression = aggression.clamp(0.4, 1.8);
        }
    }

    pub fn reset(&mut self) {
        self.ref_ring.fill(0.0);
        self.ref_write_pos = 0;
        self.ref_total_samples = 0;
        self.hops_since_ref_push = usize::MAX / 2;
        self.mic_accum.clear();
        self.mic_window_buf.fill(0.0);
        self.ola_tail.fill(0.0);
        self.ref_env_db.fill(FLOOR_DB);
        self.mic_env_db.fill(FLOOR_DB);
        self.hop_count = 0;
        self.lag_hops = -1;
        self.candidate_lag = -1;
        self.candidate_runs = 0;
        self.lock_conf = 0.0;
        self.x_hist = [[Complex::default(); NUM_BINS]; NUM_PARTITIONS];
        self.weights = [[Complex::default(); NUM_BINS]; NUM_PARTITIONS];
        self.px_smooth.fill(1e-4);
        self.pe_smooth.fill(1e-4);
        self.py_smooth.fill(1e-4);
        self.s_my_smooth.fill(Complex::default());
        self.pm_smooth.fill(1e-4);
        self.erle_db_smooth = 0.0;
        self.p_genuine_smooth = 1.0;
        self.noise_floor_db = -65.0;
    }

    /// Push outbound reference PCM (what Ferni played). Resamples linearly if `sample_rate != 16000`.
    pub fn push_reference_i16(&mut self, samples: &[i16], sample_rate: u32) {
        if samples.is_empty() {
            return;
        }
        self.hops_since_ref_push = 0;
        let sr = sample_rate.max(8000) as usize;
        if sr == SAMPLE_RATE {
            for &s in samples {
                self.ref_ring[self.ref_write_pos] = s as f32 / 32768.0;
                self.ref_write_pos = (self.ref_write_pos + 1) % REF_RING_SAMPLES;
                self.ref_total_samples += 1;
            }
            return;
        }
        // Simple linear resampling to 16 kHz
        let ratio = sr as f64 / SAMPLE_RATE as f64;
        let out_len = ((samples.len() as f64) / ratio).round() as usize;
        for i in 0..out_len {
            let src = i as f64 * ratio;
            let idx = (src as usize).min(samples.len() - 1);
            let next = (idx + 1).min(samples.len() - 1);
            let frac = (src - idx as f64) as f32;
            let val = (samples[idx] as f32 * (1.0 - frac) + samples[next] as f32 * frac) / 32768.0;
            self.ref_ring[self.ref_write_pos] = val;
            self.ref_write_pos = (self.ref_write_pos + 1) % REF_RING_SAMPLES;
            self.ref_total_samples += 1;
        }
    }

    /// Read a 512-sample reference window ending `lag_samples` before `ref_write_pos`.
    fn read_ref_window(&self, lag_samples: usize, out: &mut [f32; FFT_SIZE]) {
        if self.ref_total_samples < lag_samples + FFT_SIZE {
            out.fill(0.0);
            return;
        }
        let end = (self.ref_write_pos + REF_RING_SAMPLES - (lag_samples % REF_RING_SAMPLES))
            % REF_RING_SAMPLES;
        let start = (end + REF_RING_SAMPLES - FFT_SIZE) % REF_RING_SAMPLES;
        for i in 0..FFT_SIZE {
            out[i] = self.ref_ring[(start + i) % REF_RING_SAMPLES];
        }
    }

    /// Compute 10 ms reference energy ending `offset_hops` before `ref_write_pos`.
    fn ref_hop_db(&self, offset_hops: usize) -> f32 {
        // Once outbound playout stops (> 120 ms without new reference audio), stop re-reading
        // the loud tail of the prior reply so `ref_active` cleanly decays to false.
        if self.hops_since_ref_push >= 12 {
            return FLOOR_DB;
        }
        let back = (offset_hops + 1) * HOP_SIZE;
        if self.ref_total_samples < back {
            return FLOOR_DB;
        }
        let start = (self.ref_write_pos + REF_RING_SAMPLES - (back % REF_RING_SAMPLES))
            % REF_RING_SAMPLES;
        let mut acc = 0.0f32;
        for i in 0..HOP_SIZE {
            let v = self.ref_ring[(start + i) % REF_RING_SAMPLES];
            acc += v * v;
        }
        to_db(acc / HOP_SIZE as f32)
    }

    fn ref_env_at(&self, h: isize) -> f32 {
        if h < 0 || (h as usize) >= self.hop_count || self.hop_count.saturating_sub(h as usize) >= ENV_HIST {
            return FLOOR_DB;
        }
        self.ref_env_db[(h as usize) % ENV_HIST]
    }

    fn ref_active_in_window(&self, h: usize, span: usize) -> bool {
        for k in 0..span {
            if self.ref_env_at(h as isize - k as isize) > ACTIVE_DB {
                return true;
            }
        }
        false
    }

    /// Estimate bulk echo lag in hops (0..MAX_LAG_HOPS) via normalized envelope cross-correlation.
    fn update_lag_estimate(&mut self, h: usize) {
        let win = 60usize.min(h);
        if win < 20 {
            return;
        }
        let mut mic_mean = 0.0f32;
        for k in 0..win {
            mic_mean += self.mic_env_db[(h - k) % ENV_HIST];
        }
        mic_mean /= win as f32;

        let mut mic_var = 0.0f32;
        for k in 0..win {
            let d = self.mic_env_db[(h - k) % ENV_HIST] - mic_mean;
            mic_var += d * d;
        }
        if mic_var < 1.0 {
            return;
        }

        let mut best_lag = -1i32;
        let mut best_corr = 0.0f32;

        for lag in 0..=MAX_LAG_HOPS {
            let mut ref_mean = 0.0f32;
            for k in 0..win {
                ref_mean += self.ref_env_at(h as isize - lag as isize - k as isize);
            }
            ref_mean /= win as f32;

            let mut ref_var = 0.0f32;
            let mut cov = 0.0f32;
            for k in 0..win {
                let dm = self.mic_env_db[(h - k) % ENV_HIST] - mic_mean;
                let dr = self.ref_env_at(h as isize - lag as isize - k as isize) - ref_mean;
                ref_var += dr * dr;
                cov += dm * dr;
            }
            if ref_var < 1.0 {
                continue;
            }
            let corr = cov / (mic_var * ref_var).sqrt().max(1e-6);
            if corr > best_corr {
                best_corr = corr;
                best_lag = lag as i32;
            }
        }

        let mic_active = mic_mean > self.noise_floor_db + 6.0;
        if mic_active && best_corr >= 0.55 && best_lag >= 0 {
            if (best_lag - self.candidate_lag).abs() <= 2 {
                self.candidate_runs += 1;
            } else {
                self.candidate_lag = best_lag;
                self.candidate_runs = 1;
            }
            if self.candidate_runs >= 2 {
                if self.lag_hops >= 0 && (self.lag_hops - best_lag).abs() > 3 {
                    // Lag jumped noticeably -> reset adaptive weights
                    self.weights = [[Complex::default(); NUM_BINS]; NUM_PARTITIONS];
                }
                self.lag_hops = best_lag;
                self.lock_conf = best_corr.clamp(0.0, 1.0);
            }
        } else {
            self.lock_conf *= 0.92;
            if self.lock_conf < 0.25 {
                self.lag_hops = -1;
            }
        }
    }

    /// Process a single 160-sample (10 ms) hop and return cleaned hop + diagnostics.
    fn process_hop(
        &mut self,
        mic_hop: &[f32; HOP_SIZE],
        extra_ref_offset_hops: usize,
    ) -> ([f32; HOP_SIZE], f32, bool, bool) {
        let h = self.hop_count;
        self.hop_count += 1;
        self.hops_since_ref_push = self.hops_since_ref_push.saturating_add(1);

        // Track 10 ms envelopes aligned to the current hop inside the batch
        let mic_ms = mic_hop.iter().map(|v| v * v).sum::<f32>() / HOP_SIZE as f32;
        let mic_db = to_db(mic_ms);
        self.mic_env_db[h % ENV_HIST] = mic_db;
        self.ref_env_db[h % ENV_HIST] = self.ref_hop_db(extra_ref_offset_hops);

        // Update noise floor estimate gently
        if mic_db < self.noise_floor_db {
            self.noise_floor_db = 0.85 * self.noise_floor_db + 0.15 * mic_db;
        } else {
            self.noise_floor_db = (self.noise_floor_db + 0.02).min(-40.0);
        }

        if h >= 20 && h % 5 == 0 {
            self.update_lag_estimate(h);
        }

        // Shift mic analysis window by HOP_SIZE
        self.mic_window_buf.copy_within(HOP_SIZE..FFT_SIZE, 0);
        self.mic_window_buf[(FFT_SIZE - HOP_SIZE)..FFT_SIZE].copy_from_slice(mic_hop);

        let ref_active = self.ref_active_in_window(h, MAX_LAG_HOPS + 12);

        // If reference is silent, bypass cancellation cleanly (fail open)
        if !ref_active {
            self.p_genuine_smooth = 0.7 * self.p_genuine_smooth + 0.3 * 1.0;
            return (*mic_hop, 1.0, false, false);
        }

        // Windowed mic FFT
        let mut mic_win = [0.0f32; FFT_SIZE];
        for i in 0..FFT_SIZE {
            mic_win[i] = self.mic_window_buf[i] * self.window[i];
        }
        let m_spec = rfft_512(&mic_win);

        // Read reference aligned to locked lag, offset by remaining hops in the current batch
        // so pushing a 20 ms ref frame before a 20 ms mic frame aligns hop 0 and hop 1 cleanly.
        let lag_samples = ((self.lag_hops.max(0) as usize) + extra_ref_offset_hops) * HOP_SIZE;
        let mut ref_raw = [0.0f32; FFT_SIZE];
        self.read_ref_window(lag_samples, &mut ref_raw);
        let mut ref_win = [0.0f32; FFT_SIZE];
        for i in 0..FFT_SIZE {
            ref_win[i] = ref_raw[i] * self.window[i];
        }
        let x_spec = rfft_512(&ref_win);

        // Shift partition history and insert newest X
        for p in (1..NUM_PARTITIONS).rev() {
            self.x_hist[p] = self.x_hist[p - 1];
        }
        self.x_hist[0] = x_spec;

        // Predict echo Y(k) = sum_p W_p(k) * X_p(k) and residual E(k) = M(k) - Y(k)
        let mut y_spec = [Complex::default(); NUM_BINS];
        let mut e_spec = [Complex::default(); NUM_BINS];
        let mut mic_power_sum = 0.0f32;
        let mut err_power_sum = 0.0f32;
        let mut echo_power_sum = 0.0f32;
        let mut coh_sum = 0.0f32;
        let mut active_bins = 0usize;

        for k in 0..NUM_BINS {
            let mut y = Complex::default();
            let mut px = 0.0f32;
            for p in 0..NUM_PARTITIONS {
                y = y.add(self.weights[p][k].mul(self.x_hist[p][k]));
                px += self.x_hist[p][k].norm_sq();
            }
            let e = m_spec[k].sub(y);
            y_spec[k] = y;
            e_spec[k] = e;

            let pm = m_spec[k].norm_sq();
            let pe = e.norm_sq();
            let py = y.norm_sq();

            self.px_smooth[k] = 0.85 * self.px_smooth[k] + 0.15 * px;
            self.pm_smooth[k] = 0.85 * self.pm_smooth[k] + 0.15 * pm;
            self.pe_smooth[k] = 0.85 * self.pe_smooth[k] + 0.15 * pe;
            self.py_smooth[k] = 0.85 * self.py_smooth[k] + 0.15 * py;
            let cross = m_spec[k].mul(y.conj());
            self.s_my_smooth[k] = self.s_my_smooth[k].scale(0.85).add(cross.scale(0.15));

            // Focus double-talk & ERLE metrics on speech band (150 Hz .. 4000 Hz => bins 5..128)
            if (5..=128).contains(&k) {
                mic_power_sum += pm;
                err_power_sum += pe;
                echo_power_sum += py;
                let denom = self.pm_smooth[k] * self.py_smooth[k] + 1e-10;
                if self.py_smooth[k] > 1e-6 {
                    coh_sum += (self.s_my_smooth[k].norm_sq() / denom).clamp(0.0, 1.0);
                    active_bins += 1;
                }
            }
        }

        let mean_coherence = if active_bins > 0 {
            coh_sum / active_bins as f32
        } else {
            0.0
        };

        // Residual energy ratio: when residual >> predicted echo (or low coherence with active mic),
        // there is genuine near-end speech (double-talk).
        let erle_db = if err_power_sum > 1e-10 && mic_power_sum > err_power_sum {
            (10.0 * (mic_power_sum / err_power_sum).log10()).clamp(0.0, 35.0)
        } else {
            0.0
        };
        self.erle_db_smooth = 0.88 * self.erle_db_smooth + 0.12 * erle_db;

        let residual_above_noise =
            to_db(err_power_sum / (124.0 * FFT_SIZE as f32)) > self.noise_floor_db + 8.0;
        let filter_trained = echo_power_sum > mic_power_sum * 0.08 && self.hop_count > 12;
        let residual_exceeds_echo =
            filter_trained && err_power_sum > echo_power_sum * (0.45 * self.config.aggression);
        // Only declare double-talk once the filter has an active echo estimate; never freeze
        // adaptation on cold start before weights can converge.
        let is_double_talk = filter_trained
            && residual_above_noise
            && (mean_coherence < self.config.double_talk_threshold || residual_exceeds_echo);

        // NLMS weight update — freeze (or strongly attenuate) during double-talk
        let mu = if is_double_talk {
            self.config.step_size * 0.04
        } else {
            self.config.step_size * 1.4
        };
        let reg = 1e-3f32;
        for k in 0..NUM_BINS {
            let norm = self.px_smooth[k] + reg;
            let step_e = e_spec[k].scale(mu / norm);
            for p in 0..NUM_PARTITIONS {
                let grad = step_e.mul(self.x_hist[p][k].conj());
                let w = self.weights[p][k].add(grad);
                // Soft leakage prevents weight drift
                self.weights[p][k] = w.scale(0.9995);
            }
        }

        // Gentle Wiener residual echo suppression (only strong when NOT double-talk)
        let mut out_spec = [Complex::default(); NUM_BINS];
        for k in 0..NUM_BINS {
            let pe = self.pe_smooth[k];
            let py = self.py_smooth[k] * self.config.aggression;
            let raw_gain = if pe + py > 1e-10 {
                (pe / (pe + py * 0.65)).clamp(self.config.suppression_floor, 1.0)
            } else {
                1.0
            };
            let gain = if is_double_talk {
                raw_gain.max(0.55)
            } else {
                raw_gain
            };
            out_spec[k] = e_spec[k].scale(gain);
        }

        // Reconstruct time-domain hop via overlap-add
        let mut time_block = [0.0f32; FFT_SIZE];
        irfft_512(&out_spec, &mut time_block);
        for i in 0..FFT_SIZE {
            self.ola_tail[i] += time_block[i] * self.window[i] * self.ola_norm;
        }
        let mut cleaned_hop = [0.0f32; HOP_SIZE];
        cleaned_hop.copy_from_slice(&self.ola_tail[0..HOP_SIZE]);
        self.ola_tail.copy_within(HOP_SIZE..FFT_SIZE, 0);
        self.ola_tail[(FFT_SIZE - HOP_SIZE)..FFT_SIZE].fill(0.0);

        // Compute continuous genuine caller speech probability (0..1)
        let p_instant = if is_double_talk {
            let snr_bonus =
                ((err_power_sum / (echo_power_sum + 1e-8)).ln() * 0.25).clamp(-0.2, 0.35);
            (0.75 + snr_bonus).clamp(0.55, 0.99)
        } else if erle_db > 6.0 || (filter_trained && mean_coherence >= self.config.double_talk_threshold) {
            (0.22 * (1.0 - mean_coherence).max(0.05)).clamp(0.02, 0.22)
        } else {
            // Unlocked or zero echo-filter evidence -> fail open as genuine caller speech
            if self.lag_hops < 0 || (!filter_trained && erle_db <= 3.0) {
                0.85
            } else {
                0.35
            }
        };
        self.p_genuine_smooth = 0.65 * self.p_genuine_smooth + 0.35 * p_instant;

        (cleaned_hop, self.p_genuine_smooth, is_double_talk, ref_active)
    }

    /// Process an inbound mic Int16 PCM frame (16 kHz mono).
    pub fn process_mic_i16(&mut self, mic: &[i16]) -> AecFrameResult {
        if mic.is_empty() {
            return AecFrameResult {
                cleaned_pcm: Vec::new(),
                p_genuine: self.p_genuine_smooth,
                echo_return_loss_db: self.erle_db_smooth,
                lag_ms: if self.lag_hops >= 0 {
                    Some((self.lag_hops as f32) * 10.0)
                } else {
                    None
                },
                lock_conf: self.lock_conf,
                is_double_talk: false,
                ref_active: false,
                would_suppress: false,
            };
        }

        for &s in mic {
            self.mic_accum.push(s as f32 / 32768.0);
        }

        let mut cleaned_out = Vec::with_capacity(mic.len());
        let mut last_p = self.p_genuine_smooth;
        let mut any_double_talk = false;
        let mut any_ref_active = false;

        let total_hops = self.mic_accum.len() / HOP_SIZE;
        let mut hop_idx = 0usize;
        let mut consumed = 0usize;
        while self.mic_accum.len() - consumed >= HOP_SIZE {
            let mut hop = [0.0f32; HOP_SIZE];
            hop.copy_from_slice(&self.mic_accum[consumed..consumed + HOP_SIZE]);
            consumed += HOP_SIZE;
            let remaining_hops = total_hops.saturating_sub(hop_idx + 1);
            hop_idx += 1;

            let (cleaned_hop, p, dt, ra) = self.process_hop(&hop, remaining_hops);
            last_p = p;
            any_double_talk |= dt;
            any_ref_active |= ra;

            for v in cleaned_hop {
                let clamped = v.clamp(-1.0, 1.0);
                cleaned_out.push((clamped * 32767.0).round() as i16);
            }
        }
        if consumed > 0 {
            self.mic_accum.drain(0..consumed);
        }

        // Pad if caller passed a non-multiple of 160 samples so output matches input cadence
        while cleaned_out.len() < mic.len() {
            cleaned_out.push(0);
        }
        cleaned_out.truncate(mic.len());

        let locked = self.lag_hops >= 0;
        let would_suppress = any_ref_active && !any_double_talk && last_p < 0.30;

        AecFrameResult {
            cleaned_pcm: cleaned_out,
            p_genuine: last_p,
            echo_return_loss_db: self.erle_db_smooth,
            lag_ms: if locked {
                Some((self.lag_hops as f32) * 10.0)
            } else {
                None
            },
            lock_conf: self.lock_conf,
            is_double_talk: any_double_talk,
            ref_active: any_ref_active,
            would_suppress,
        }
    }
}

// ============================================================================
// NAPI BINDINGS
// ============================================================================

#[napi(object)]
pub struct NativeAecFrameResult {
    pub cleaned_pcm: Int16Array,
    pub p_genuine: f64,
    pub echo_return_loss_db: f64,
    pub lag_ms: Option<f64>,
    pub lock_conf: f64,
    pub is_double_talk: bool,
    pub ref_active: bool,
    pub would_suppress: bool,
}

#[napi]
pub struct NativeSubbandAec {
    inner: SubbandAec,
}

#[napi]
impl NativeSubbandAec {
    #[napi(constructor)]
    pub fn new(aggression: Option<f64>) -> Self {
        let mut cfg = SubbandAecConfig::default();
        if let Some(a) = aggression {
            if a.is_finite() {
                cfg.aggression = (a as f32).clamp(0.4, 1.8);
            }
        }
        Self {
            inner: SubbandAec::new(cfg),
        }
    }

    /// Push outbound reference PCM (room TTS or backchannel clips) into the AEC reference ring.
    #[napi]
    pub fn push_reference(&mut self, samples: Int16Array, sample_rate: u32) {
        self.inner.push_reference_i16(samples.as_ref(), sample_rate);
    }

    /// Process an inbound 16 kHz mono mic frame and return echo-cleaned PCM + double-talk diagnostics.
    #[napi]
    pub fn process_mic_frame(&mut self, samples: Int16Array) -> NativeAecFrameResult {
        let r = self.inner.process_mic_i16(samples.as_ref());
        NativeAecFrameResult {
            cleaned_pcm: Int16Array::new(r.cleaned_pcm),
            p_genuine: r.p_genuine as f64,
            echo_return_loss_db: r.echo_return_loss_db as f64,
            lag_ms: r.lag_ms.map(|v| v as f64),
            lock_conf: r.lock_conf as f64,
            is_double_talk: r.is_double_talk,
            ref_active: r.ref_active,
            would_suppress: r.would_suppress,
        }
    }

    /// Tune route aggression at runtime (e.g., 1.3 for speakerphone, 0.6 for AirPods/headset).
    #[napi]
    pub fn set_aggression(&mut self, aggression: f64) {
        self.inner.set_aggression(aggression as f32);
    }

    #[napi]
    pub fn reset(&mut self) {
        self.inner.reset();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine_i16(freq: f32, amp: f32, n: usize, offset: usize) -> Vec<i16> {
        (0..n)
            .map(|i| {
                let t = (i + offset) as f32 / SAMPLE_RATE as f32;
                let s = (2.0 * PI * freq * t).sin() * amp;
                (s.clamp(-1.0, 1.0) * 32767.0) as i16
            })
            .collect()
    }

    fn rms_i16(buf: &[i16]) -> f32 {
        if buf.is_empty() {
            return 0.0;
        }
        let sum: f32 = buf
            .iter()
            .map(|&s| {
                let f = s as f32 / 32768.0;
                f * f
            })
            .sum();
        (sum / buf.len() as f32).sqrt()
    }

    #[test]
    fn irfft_reconstructs_signal() {
        let mut x = [0.0f32; FFT_SIZE];
        for (i, v) in x.iter_mut().enumerate() {
            *v = (2.0 * PI * 7.0 * i as f32 / FFT_SIZE as f32).sin()
                + 0.4 * (2.0 * PI * 19.0 * i as f32 / FFT_SIZE as f32).cos();
        }
        let spec = rfft_512(&x);
        let mut recon = [0.0f32; FFT_SIZE];
        irfft_512(&spec, &mut recon);
        let max_err = x
            .iter()
            .zip(recon.iter())
            .map(|(a, b)| (a - b).abs())
            .fold(0.0f32, f32::max);
        assert!(max_err < 1e-4, "IFFT reconstruction error too high: {max_err}");
    }

    #[test]
    fn suppresses_pure_echo_and_achieves_erle() {
        let mut aec = SubbandAec::new(SubbandAecConfig::default());
        // Feed 1.2 seconds of modulated multi-tone reference and attenuated 0-lag echo
        let mut last_res = None;
        let mut in_rms = 0.0f32;
        let mut out_rms = 0.0f32;

        for frame_idx in 0..80 {
            let offset = frame_idx * 320;
            // Speech-like amplitude modulation so envelope correlation locks cleanly
            let env = 0.35 + 0.3 * ((frame_idx as f32 * 0.35).sin().abs());
            let mut ref_frame = vec![0i16; 320];
            let mut mic_frame = vec![0i16; 320];
            for i in 0..320 {
                let t = (offset + i) as f32 / SAMPLE_RATE as f32;
                let sig = env
                    * (0.5 * (2.0 * PI * 320.0 * t).sin()
                        + 0.35 * (2.0 * PI * 780.0 * t).sin()
                        + 0.25 * (2.0 * PI * 1450.0 * t).sin());
                ref_frame[i] = (sig.clamp(-1.0, 1.0) * 32767.0) as i16;
                mic_frame[i] = ((sig * 0.5).clamp(-1.0, 1.0) * 32767.0) as i16;
            }
            aec.push_reference_i16(&ref_frame, SAMPLE_RATE as u32);
            let res = aec.process_mic_i16(&mic_frame);
            if frame_idx >= 50 {
                in_rms += rms_i16(&mic_frame);
                out_rms += rms_i16(&res.cleaned_pcm);
            }
            last_res = Some(res);
        }

        let res = last_res.unwrap();
        let attenuation_db = 20.0 * (in_rms / out_rms.max(1e-6)).log10();
        assert!(
            attenuation_db > 10.0,
            "Expected >10 dB echo attenuation, got {attenuation_db:.2} dB (erle={:.2})",
            res.echo_return_loss_db
        );
        assert!(
            res.would_suppress,
            "Expected pure echo to trigger would_suppress (p_genuine={:.3}, dt={})",
            res.p_genuine,
            res.is_double_talk
        );
    }

    #[test]
    fn preserves_caller_double_talk_over_echo() {
        let mut aec = SubbandAec::new(SubbandAecConfig::default());
        // First converge on pure echo (300 Hz + 700 Hz)
        for frame_idx in 0..45 {
            let offset = frame_idx * 320;
            let ref_frame = sine_i16(350.0, 0.5, 320, offset);
            let mic_frame: Vec<i16> = ref_frame.iter().map(|&s| (s as f32 * 0.4) as i16).collect();
            aec.push_reference_i16(&ref_frame, SAMPLE_RATE as u32);
            aec.process_mic_i16(&mic_frame);
        }

        // Now caller interrupts with distinct near-end speech (1100 Hz + 2100 Hz)
        let mut dt_frames = 0;
        let mut max_p = 0.0f32;
        for frame_idx in 45..65 {
            let offset = frame_idx * 320;
            let ref_frame = sine_i16(350.0, 0.5, 320, offset);
            let caller = sine_i16(1350.0, 0.45, 320, offset);
            let mic_frame: Vec<i16> = ref_frame
                .iter()
                .zip(caller.iter())
                .map(|(&r, &c)| {
                    ((r as f32 * 0.4 + c as f32).clamp(-32768.0, 32767.0)) as i16
                })
                .collect();
            aec.push_reference_i16(&ref_frame, SAMPLE_RATE as u32);
            let res = aec.process_mic_i16(&mic_frame);
            if res.is_double_talk {
                dt_frames += 1;
            }
            max_p = max_p.max(res.p_genuine);
        }

        assert!(dt_frames >= 8, "Expected double-talk detection, got {dt_frames} frames");
        assert!(max_p > 0.65, "Expected high genuine speech prob during double-talk, got {max_p:.3}");
    }

    #[test]
    fn passes_caller_through_untouched_when_ref_silent() {
        let mut aec = SubbandAec::new(SubbandAecConfig::default());
        let caller = sine_i16(440.0, 0.4, 320, 0);
        let res = aec.process_mic_i16(&caller);
        assert!(!res.ref_active);
        assert!(!res.would_suppress);
        assert!(res.p_genuine > 0.95);
        assert!((rms_i16(&res.cleaned_pcm) - rms_i16(&caller)).abs() < 0.01);
    }

    #[test]
    fn fails_open_on_clean_headset_with_zero_echo() {
        let mut aec = SubbandAec::new(SubbandAecConfig::default());
        // Agent talks while headset caller is silent (no echo leaked into mic)
        let silent = vec![0i16; 320];
        for frame_idx in 0..80 {
            let ref_frame = sine_i16(260.0, 0.5, 320, frame_idx * 320);
            aec.push_reference_i16(&ref_frame, SAMPLE_RATE as u32);
            aec.process_mic_i16(&silent);
        }
        // Caller interrupts cleanly while agent continues talking
        let mut min_p = 1.0f32;
        for frame_idx in 80..110 {
            let offset = frame_idx * 320;
            let ref_frame = sine_i16(260.0, 0.5, 320, offset);
            let caller = sine_i16(880.0, 0.4, 320, offset);
            aec.push_reference_i16(&ref_frame, SAMPLE_RATE as u32);
            let res = aec.process_mic_i16(&caller);
            assert!(!res.would_suppress, "Clean headset speech must never be suppressed");
            min_p = min_p.min(res.p_genuine);
        }
        assert!(
            min_p >= 0.75,
            "Expected clean headset interruption to stay >= 0.75 p_genuine, got {min_p:.3}"
        );
    }
}
