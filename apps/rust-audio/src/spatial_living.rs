//! Binaural 3D Spatializer (Woodworth ITD + ILD + Head-Shadow LPF) and Organic
//! Micro-Breath Presence Synthesizer for Living Voice Roundtables.
//!
//! Designed for zero-glitch real-time audio at 16 kHz / 24 kHz / 48 kHz:
//! - Interaural Time Delay (ITD): Woodworth spherical-head model (a = 0.0875 m, c = 343 m/s)
//! - Interaural Level Difference (ILD): equal-power sin/cos law + contralateral head-shadow LPF
//! - Soft Inhale Synthesizer: deterministic band-shaped pink breath with smooth Hann envelope

use napi::bindgen_prelude::Int16Array;
use napi_derive::napi;
use std::f32::consts::PI;

const HEAD_RADIUS_M: f32 = 0.0875;
const SPEED_OF_SOUND_MS: f32 = 343.0;
const MAX_DELAY_SAMPLES: usize = 64; // > 1.3 ms @ 48 kHz

/// Compute interaural time delay in seconds using Woodworth's spherical-head formula.
pub fn woodworth_itd_seconds(azimuth_deg: f32) -> f32 {
    let clamped = azimuth_deg.clamp(-90.0, 90.0);
    let rad = clamped.to_radians();
    (HEAD_RADIUS_M / SPEED_OF_SOUND_MS) * (rad + rad.sin())
}

/// Stateful binaural stereo spatializer with fractional-sample ITD delay lines
/// and 1-pole head-shadow filtering on the contralateral ear.
#[napi]
pub struct NativeBinauralSpatializer {
    sample_rate: f32,
    delay_buf: [f32; MAX_DELAY_SAMPLES],
    write_pos: usize,
    lp_left: f32,
    lp_right: f32,
}

#[napi]
impl NativeBinauralSpatializer {
    #[napi(constructor)]
    pub fn new(sample_rate: u32) -> Self {
        Self {
            sample_rate: (sample_rate.max(8000)) as f32,
            delay_buf: [0.0; MAX_DELAY_SAMPLES],
            write_pos: 0,
            lp_left: 0.0,
            lp_right: 0.0,
        }
    }

    #[napi]
    pub fn reset(&mut self) {
        self.delay_buf = [0.0; MAX_DELAY_SAMPLES];
        self.write_pos = 0;
        self.lp_left = 0.0;
        self.lp_right = 0.0;
    }

    fn read_delayed(&self, delay_samples: f32) -> f32 {
        let max_d = (MAX_DELAY_SAMPLES - 2) as f32;
        let d = delay_samples.clamp(0.0, max_d);
        let d_floor = d.floor() as usize;
        let frac = d - d_floor as f32;
        let idx0 = (self.write_pos + MAX_DELAY_SAMPLES - d_floor) % MAX_DELAY_SAMPLES;
        let idx1 = (idx0 + MAX_DELAY_SAMPLES - 1) % MAX_DELAY_SAMPLES;
        let s0 = self.delay_buf[idx0];
        let s1 = self.delay_buf[idx1];
        s0 + (s1 - s0) * frac
    }

    /// Spatialize mono Int16 PCM to interleaved stereo Int16 PCM (`[L0, R0, L1, R1, ...]`).
    /// Positive `azimuth_deg` pans right; negative pans left. `head_yaw_deg` shifts the
    /// apparent seat angle smoothly for AirPods head-tracking.
    #[napi]
    pub fn process_mono_to_stereo(
        &mut self,
        mono: Int16Array,
        azimuth_deg: f64,
        head_yaw_deg: f64,
    ) -> Int16Array {
        let out = self.process_slice(&mono, azimuth_deg as f32, head_yaw_deg as f32);
        Int16Array::new(out)
    }

    pub fn process_slice(
        &mut self,
        mono: &[i16],
        azimuth_deg: f32,
        head_yaw_deg: f32,
    ) -> Vec<i16> {
        let effective_az = (azimuth_deg - head_yaw_deg).clamp(-90.0, 90.0);
        let itd_samples = woodworth_itd_seconds(effective_az) * self.sample_rate;
        let (delay_l, delay_r) = if itd_samples >= 0.0 {
            (itd_samples, 0.0) // source on right -> left ear delayed
        } else {
            (0.0, -itd_samples) // source on left -> right ear delayed
        };

        // Equal-power panning with subtle head-shadow attenuation on far ear
        let pan = (effective_az / 90.0).clamp(-1.0, 1.0);
        let angle = (pan + 1.0) * (PI * 0.25);
        let gain_l = angle.cos();
        let gain_r = angle.sin();

        // Contralateral head-shadow LPF alpha (stronger darkening as |azimuth| grows)
        let shadow = pan.abs();
        let alpha_far = (0.35 + (1.0 - shadow) * 0.65).clamp(0.25, 1.0);
        let alpha_l = if pan > 0.0 { alpha_far } else { 1.0 };
        let alpha_r = if pan < 0.0 { alpha_far } else { 1.0 };

        let mut stereo = Vec::with_capacity(mono.len() * 2);
        for &sample in mono {
            let x = sample as f32 / 32768.0;
            self.delay_buf[self.write_pos] = x;

            let raw_l = self.read_delayed(delay_l) * gain_l;
            let raw_r = self.read_delayed(delay_r) * gain_r;

            self.lp_left += alpha_l * (raw_l - self.lp_left);
            self.lp_right += alpha_r * (raw_r - self.lp_right);

            let out_l = (self.lp_left * 32767.0).round().clamp(-32768.0, 32767.0) as i16;
            let out_r = (self.lp_right * 32767.0).round().clamp(-32768.0, 32767.0) as i16;
            stereo.push(out_l);
            stereo.push(out_r);

            self.write_pos = (self.write_pos + 1) % MAX_DELAY_SAMPLES;
        }
        stereo
    }
}

/// Synthesize a gentle, organic micro-inhale PCM cue (zero clicks, smooth cosine-squared
/// envelope, pink-filtered breath texture) to eliminate digital dead-air before LLM first audio.
pub fn synthesize_soft_inhale_vec(
    sample_rate: u32,
    duration_ms: u32,
    gain: f32,
    seed: u32,
) -> Vec<i16> {
    let sr = sample_rate.max(8000);
    let dur = duration_ms.clamp(40, 260);
    let n = ((sr as u64 * dur as u64) / 1000) as usize;
    let safe_gain = gain.clamp(0.0, 0.25);

    let mut state: u32 = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223) | 1;
    let mut b0 = 0.0_f32;
    let mut b1 = 0.0_f32;
    let mut hp_prev = 0.0_f32;
    let mut out = Vec::with_capacity(n);

    for i in 0..n {
        // Xorshift32 deterministic white noise in [-1, 1]
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        let white = ((state as f32) / (u32::MAX as f32)) * 2.0 - 1.0;

        // Soft breath shaping: 2-pole pink warmth + gentle high-pass to strip DC rumble
        b0 = 0.92 * b0 + 0.08 * white;
        b1 = 0.72 * b1 + 0.28 * b0;
        let shaped = b1 - 0.85 * hp_prev;
        hp_prev = b1;

        // Asymmetric natural inhale envelope: smoother rise, faster soft release
        let t = (i as f32) / (n.max(1) as f32);
        let env = (PI * t).sin().powi(2) * (1.0 - 0.25 * t);
        let sample = (shaped * env * safe_gain * 32767.0)
            .round()
            .clamp(-32768.0, 32767.0) as i16;
        out.push(sample);
    }
    out
}

#[napi]
pub fn synthesize_soft_inhale_pcm(
    sample_rate: u32,
    duration_ms: u32,
    gain: f64,
    seed: u32,
) -> Int16Array {
    Int16Array::new(synthesize_soft_inhale_vec(
        sample_rate,
        duration_ms,
        gain as f32,
        seed,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn woodworth_itd_is_symmetric_and_physically_bounded() {
        let right = woodworth_itd_seconds(30.0);
        let left = woodworth_itd_seconds(-30.0);
        assert!((right + left).abs() < 1e-6);
        assert!(right > 0.0002 && right < 0.0004);
        assert!(woodworth_itd_seconds(90.0) < 0.0007);
    }

    #[test]
    fn right_panned_persona_is_louder_in_right_ear_and_head_yaw_recenters() {
        let mono: Vec<i16> = (0..640)
            .map(|i| ((2.0 * PI * 440.0 * i as f32 / 16000.0).sin() * 14000.0) as i16)
            .collect();

        let mut sp = NativeBinauralSpatializer::new(16000);
        let stereo_right = sp.process_slice(&mono, 32.0, 0.0);
        let rms = |ch: usize, buf: &[i16]| -> f32 {
            let sum: f32 = buf
                .iter()
                .skip(ch)
                .step_by(2)
                .map(|&s| (s as f32) * (s as f32))
                .sum();
            (sum / (buf.len() / 2) as f32).sqrt()
        };
        assert!(rms(1, &stereo_right) > rms(0, &stereo_right) * 1.4);

        // Turning head +32 deg toward right-seated persona recenters them equally in both ears
        sp.reset();
        let stereo_centered = sp.process_slice(&mono, 32.0, 32.0);
        let ratio = rms(1, &stereo_centered) / rms(0, &stereo_centered).max(1.0);
        assert!((ratio - 1.0).abs() < 0.05, "expected centered ratio ~1.0, got {ratio}");
    }

    #[test]
    fn soft_inhale_pcm_has_smooth_endpoints_and_subtle_amplitude() {
        let pcm = synthesize_soft_inhale_vec(16000, 120, 0.08, 42);
        assert_eq!(pcm.len(), 1920);
        assert_eq!(pcm[0], 0);
        assert!(pcm[pcm.len() - 1].abs() <= 4);
        let peak = pcm.iter().map(|s| s.unsigned_abs()).max().unwrap_or(0);
        assert!(peak > 15 && peak < 2500, "unexpected inhale peak {peak}");
    }
}
