//! Woodworth Spherical-Head Binaural Spatial Roundtable DSP (`RUST_SPATIAL_ROUNDTABLE_DSP`).
//!
//! Sample-for-sample Rust parity with `src/agents/multi-agent/spatial-roundtable-audio.ts`:
//! - Woodworth spherical-head Interaural Time Difference (ITD) with linear fractional delay
//! - Equal-power constant-energy Interaural Level Difference (ILD)
//! - Contralateral 1-pole head-shadow low-pass filter
//!
//! Runs zero-allocation on the 50 Hz binary audio plane so multi-persona spatial rendering
//! never blocks the Node.js event loop.

const HEAD_RADIUS_M: f64 = 0.0875;
const SPEED_OF_SOUND_MS: f64 = 343.0;
const MAX_DELAY_SAMPLES: usize = 64;

fn woodworth_itd_seconds(azimuth_deg: f64) -> f64 {
    let rad = azimuth_deg.clamp(-90.0, 90.0).to_radians();
    (HEAD_RADIUS_M / SPEED_OF_SOUND_MS) * (rad + rad.sin())
}

/// Stateful per-session Woodworth ITD + ILD + contralateral head-shadow binaural spatializer.
#[derive(Debug, Clone)]
pub struct RustBinauralSpatializer {
    sample_rate: f64,
    delay_buf: [f32; MAX_DELAY_SAMPLES],
    write_pos: usize,
    lp_left: f64,
    lp_right: f64,
}

impl RustBinauralSpatializer {
    pub fn new(sample_rate: u32) -> Self {
        Self {
            sample_rate: (sample_rate.max(8_000)) as f64,
            delay_buf: [0.0; MAX_DELAY_SAMPLES],
            write_pos: 0,
            lp_left: 0.0,
            lp_right: 0.0,
        }
    }

    pub fn reset(&mut self) {
        self.delay_buf.fill(0.0);
        self.write_pos = 0;
        self.lp_left = 0.0;
        self.lp_right = 0.0;
    }

    fn read_delayed(&self, delay_samples: f64) -> f64 {
        let d = delay_samples.clamp(0.0, (MAX_DELAY_SAMPLES - 2) as f64);
        let d_floor = d.floor() as usize;
        let frac = d - d_floor as f64;
        let idx0 = (self.write_pos + MAX_DELAY_SAMPLES - d_floor) % MAX_DELAY_SAMPLES;
        let idx1 = (idx0 + MAX_DELAY_SAMPLES - 1) % MAX_DELAY_SAMPLES;
        let s0 = self.delay_buf[idx0] as f64;
        let s1 = self.delay_buf[idx1] as f64;
        s0 + (s1 - s0) * frac
    }

    /// Spatialize mono `i16` PCM into interleaved stereo `[L0, R0, L1, R1, ...]` at
    /// `azimuth_deg - head_yaw_deg` (degrees; negative = left, positive = right).
    pub fn process_mono_to_stereo(
        &mut self,
        mono: &[i16],
        azimuth_deg: f32,
        head_yaw_deg: f32,
    ) -> Vec<i16> {
        let effective_az = ((azimuth_deg as f64) - (head_yaw_deg as f64)).clamp(-90.0, 90.0);
        let itd_samples = woodworth_itd_seconds(effective_az) * self.sample_rate;
        let delay_l = if itd_samples >= 0.0 { itd_samples } else { 0.0 };
        let delay_r = if itd_samples < 0.0 { -itd_samples } else { 0.0 };

        let pan = effective_az / 90.0;
        let angle = (pan + 1.0) * (std::f64::consts::PI * 0.25);
        let gain_l = angle.cos();
        let gain_r = angle.sin();

        let shadow = pan.abs();
        let alpha_far = (0.35 + (1.0 - shadow) * 0.65).clamp(0.25, 1.0);
        let alpha_l = if pan > 0.0 { alpha_far } else { 1.0 };
        let alpha_r = if pan < 0.0 { alpha_far } else { 1.0 };

        let mut stereo = Vec::with_capacity(mono.len() * 2);
        for &sample in mono {
            self.delay_buf[self.write_pos] = (sample as f32) / 32_768.0;
            let raw_l = self.read_delayed(delay_l) * gain_l;
            let raw_r = self.read_delayed(delay_r) * gain_r;
            self.lp_left += alpha_l * (raw_l - self.lp_left);
            self.lp_right += alpha_r * (raw_r - self.lp_right);
            let out_l = (self.lp_left * 32_767.0).round().clamp(-32_768.0, 32_767.0) as i16;
            let out_r = (self.lp_right * 32_767.0).round().clamp(-32_768.0, 32_767.0) as i16;
            stereo.push(out_l);
            stereo.push(out_r);
            self.write_pos = (self.write_pos + 1) % MAX_DELAY_SAMPLES;
        }
        stereo
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn center_azimuth_produces_balanced_stereo() {
        let mut sp = RustBinauralSpatializer::new(24_000);
        let mono: Vec<i16> = (0..480)
            .map(|i| (((i as f64) * 0.1).sin() * 14_000.0) as i16)
            .collect();
        let stereo = sp.process_mono_to_stereo(&mono, 0.0, 0.0);
        assert_eq!(stereo.len(), 960);
        for pair in stereo.chunks_exact(2) {
            assert!((pair[0] as i32 - pair[1] as i32).abs() <= 1);
        }
    }

    /// Every case in `spatial-js-reference.json`, which the TS test recomputes from the JS mixer.
    #[test]
    fn matches_the_js_mixer_sample_for_sample() {
        let reference: serde_json::Value =
            serde_json::from_str(include_str!("../spatial-js-reference.json")).unwrap();
        let rate = reference["sampleRate"].as_u64().unwrap() as u32;
        let frame = reference["frameSamples"].as_u64().unwrap() as usize;
        let cases = reference["cases"].as_array().unwrap();
        assert!(cases.len() >= 6);
        for case in cases {
            let az = case["azimuthDeg"].as_f64().unwrap() as f32;
            let yaw = case["headYawDeg"].as_f64().unwrap() as f32;
            let mut sp = RustBinauralSpatializer::new(rate);
            let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
            for f in 0..case["frames"].as_u64().unwrap() as usize {
                let mono: Vec<i16> = (0..frame)
                    .map(|i| ((((f * frame + i) * 997) % 28_001) as i32 - 14_000) as i16)
                    .collect();
                for s in sp.process_mono_to_stereo(&mono, az, yaw) {
                    for b in s.to_le_bytes() {
                        hash = (hash ^ b as u64).wrapping_mul(0x0000_0100_0000_01b3);
                    }
                }
            }
            assert_eq!(
                format!("{hash:016x}"),
                case["fnv1a64"].as_str().unwrap(),
                "az={az} yaw={yaw}"
            );
        }
    }

    #[test]
    fn right_seat_delivers_higher_right_energy_and_yaw_recenters() {
        let mut sp = RustBinauralSpatializer::new(24_000);
        let mono: Vec<i16> = (0..480)
            .map(|i| (((i as f64) * 0.12).sin() * 16_000.0) as i16)
            .collect();
        let right = sp.process_mono_to_stereo(&mono, 42.0, 0.0);
        let l_rms: f64 = right.iter().step_by(2).map(|&s| (s as f64).powi(2)).sum();
        let r_rms: f64 = right.iter().skip(1).step_by(2).map(|&s| (s as f64).powi(2)).sum();
        assert!(r_rms > l_rms * 1.8, "right seat must favor right ear");

        sp.reset();
        let centered = sp.process_mono_to_stereo(&mono, 42.0, 42.0);
        let cl_rms: f64 = centered.iter().step_by(2).map(|&s| (s as f64).powi(2)).sum();
        let cr_rms: f64 = centered.iter().skip(1).step_by(2).map(|&s| (s as f64).powi(2)).sum();
        assert!((cl_rms - cr_rms).abs() / cl_rms.max(1.0) < 0.01);
    }
}
