//! Zero-Copy Multi-Track Group Call Audio Mixer & Adaptive Per-Track Speech VAD.
//!
//! Replaces per-frame JavaScript int16 summing and fixed-threshold RMS tracking in
//! `GROUP_CALL` rooms (`RoomMixInput` + `TalkerLedger`) with a single native Rust pass:
//! - Saturated `i16` mixing across owner + up to 4 concurrent guest tracks
//! - Adaptive per-track noise-floor estimation + speech-band Zero-Crossing Rate (ZCR) VAD
//!   so steady HVAC/fan noise on a guest mic never steals speaker attribution
//! - Monotonic 60 s speaker-dominance ring buffer with fail-closed simultaneous-speech detection
//!   (returns `None` when two speakers overlap substantially so callers label `[unclear]`).

#[cfg(feature = "napi")]
use napi::bindgen_prelude::*;
#[cfg(feature = "napi")]
use napi_derive::napi;
use std::collections::{HashMap, VecDeque};

const FRAME_MS: f64 = 10.0;
const LEDGER_RETENTION_MS: f64 = 60_000.0;
const MIN_VOICED_RMS: f32 = 450.0;
const INITIAL_NOISE_FLOOR: f32 = 220.0;
const MIN_NOISE_FLOOR: f32 = 120.0;
const MAX_NOISE_FLOOR: f32 = 2_200.0;
const SNR_MULTIPLIER: f32 = 2.6;
const MIN_SPEECH_ZCR: f32 = 0.012;
const MAX_SPEECH_ZCR: f32 = 0.45;
const SIMULTANEOUS_RATIO: f64 = 0.40;
const SIMULTANEOUS_MIN_MS: f64 = 120.0;

#[derive(Clone, Debug)]
struct TrackNoiseState {
    noise_floor_rms: f32,
}

impl Default for TrackNoiseState {
    fn default() -> Self {
        Self {
            noise_floor_rms: INITIAL_NOISE_FLOOR,
        }
    }
}

#[derive(Clone, Debug)]
struct VoicedEntry {
    identity: String,
    at_ms: f64,
}

#[derive(Clone, Debug)]
pub struct GroupMixFrameResult {
    pub mixed_pcm: Vec<i16>,
    pub active_speakers: Vec<String>,
    pub owner_rms: f32,
    pub simultaneous: bool,
}

/// Compute frame RMS (in i16 units) and Zero-Crossing Rate (0.0..=1.0) in one pass.
#[inline]
fn frame_rms_and_zcr(samples: &[i16]) -> (f32, f32) {
    if samples.is_empty() {
        return (0.0, 0.0);
    }
    let mut sum_sq: f64 = 0.0;
    let mut crossings: u32 = 0;
    let mut prev = samples[0];
    sum_sq += (prev as f64) * (prev as f64);
    for &s in &samples[1..] {
        sum_sq += (s as f64) * (s as f64);
        if (prev >= 0 && s < 0) || (prev < 0 && s >= 0) {
            crossings += 1;
        }
        prev = s;
    }
    let rms = (sum_sq / samples.len() as f64).sqrt() as f32;
    let zcr = if samples.len() > 1 {
        crossings as f32 / (samples.len() - 1) as f32
    } else {
        0.0
    };
    (rms, zcr)
}

/// Core multi-track audio mixer + adaptive speaker-dominance tracker.
pub struct GroupMixerEngine {
    owner: String,
    track_states: HashMap<String, TrackNoiseState>,
    ledger: VecDeque<VoicedEntry>,
}

impl GroupMixerEngine {
    pub fn new(owner: String) -> Self {
        Self {
            owner,
            track_states: HashMap::with_capacity(6),
            ledger: VecDeque::with_capacity(512),
        }
    }

    pub fn reset(&mut self) {
        self.track_states.clear();
        self.ledger.clear();
    }

    /// Analyze one track's frame against its adaptive noise floor and human speech ZCR band.
    fn is_track_voiced(&mut self, identity: &str, samples: &[i16]) -> (bool, f32) {
        let (rms, zcr) = frame_rms_and_zcr(samples);
        let state = self
            .track_states
            .entry(identity.to_string())
            .or_default();
        let threshold = (state.noise_floor_rms * SNR_MULTIPLIER).max(MIN_VOICED_RMS);
        let zcr_ok = (MIN_SPEECH_ZCR..=MAX_SPEECH_ZCR).contains(&zcr);
        let voiced = rms >= threshold && zcr_ok;

        // Update adaptive noise floor only when frame is not clearly speech (or when floor drops).
        if !voiced {
            let alpha = if rms < state.noise_floor_rms {
                0.15
            } else {
                0.02
            };
            state.noise_floor_rms = (state.noise_floor_rms * (1.0 - alpha) + rms * alpha)
                .clamp(MIN_NOISE_FLOOR, MAX_NOISE_FLOOR);
        }
        (voiced, rms)
    }

    /// Mix owner + guest frames with i16 saturation and update adaptive per-track speaker ledger.
    pub fn mix_frame(
        &mut self,
        owner_pcm: &[i16],
        guest_ids: &[String],
        guest_pcms: &[&[i16]],
        at_ms: f64,
    ) -> GroupMixFrameResult {
        let len = owner_pcm.len();
        let mut accum = vec![0_i32; len];
        for (dst, &s) in accum.iter_mut().zip(owner_pcm.iter()) {
            *dst = s as i32;
        }

        let mut active_speakers = Vec::with_capacity(1 + guest_ids.len());
        let owner_id = self.owner.clone();
        let (owner_voiced, owner_rms) = self.is_track_voiced(&owner_id, owner_pcm);
        if owner_voiced {
            active_speakers.push(owner_id.clone());
            self.ledger.push_back(VoicedEntry {
                identity: owner_id,
                at_ms,
            });
        }

        for (gid, gpcm) in guest_ids.iter().zip(guest_pcms.iter()) {
            if gpcm.len() == len {
                for (dst, &s) in accum.iter_mut().zip(gpcm.iter()) {
                    *dst = dst.saturating_add(s as i32);
                }
            }
            let (voiced, _) = self.is_track_voiced(gid, gpcm);
            if voiced {
                active_speakers.push(gid.clone());
                self.ledger.push_back(VoicedEntry {
                    identity: gid.clone(),
                    at_ms,
                });
            }
        }

        let cutoff = at_ms - LEDGER_RETENTION_MS;
        while let Some(front) = self.ledger.front() {
            if front.at_ms < cutoff {
                self.ledger.pop_front();
            } else {
                break;
            }
        }

        let mixed_pcm = accum
            .into_iter()
            .map(|v| v.clamp(i16::MIN as i32, i16::MAX as i32) as i16)
            .collect();

        let simultaneous = active_speakers.len() >= 2;
        GroupMixFrameResult {
            mixed_pcm,
            active_speakers,
            owner_rms,
            simultaneous,
        }
    }

    /// Return the unambiguous dominant speaker in `[from_ms, to_ms)`, or `None` if silent or
    /// two speakers overlapped substantially (fail-closed -> `[unclear]`).
    pub fn dominant_speaker(&self, from_ms: f64, to_ms: f64) -> Option<String> {
        let mut counts: HashMap<&str, f64> = HashMap::with_capacity(4);
        for entry in &self.ledger {
            if entry.at_ms < from_ms || entry.at_ms >= to_ms {
                continue;
            }
            *counts.entry(entry.identity.as_str()).or_insert(0.0) += FRAME_MS;
        }
        if counts.is_empty() {
            return None;
        }

        let mut best: Option<&str> = None;
        let mut best_ms: f64 = 0.0;
        let mut second_ms: f64 = 0.0;

        for (id, ms) in counts {
            let beats = ms > best_ms || ((ms - best_ms).abs() < 1e-6 && id == self.owner.as_str());
            if beats {
                second_ms = best_ms;
                best_ms = ms;
                best = Some(id);
            } else if ms > second_ms {
                second_ms = ms;
            }
        }

        if second_ms >= SIMULTANEOUS_MIN_MS && second_ms >= best_ms * SIMULTANEOUS_RATIO {
            return None;
        }
        best.map(|s| s.to_string())
    }
}

#[cfg(feature = "napi")]
#[napi(object)]
pub struct NativeGroupMixOutput {
    pub mixed_pcm: Int16Array,
    pub active_speakers: Vec<String>,
    pub owner_rms: f64,
    pub simultaneous: bool,
}

#[cfg(feature = "napi")]
#[napi]
pub struct NativeGroupMixer {
    inner: GroupMixerEngine,
}

#[cfg(feature = "napi")]
#[napi]
impl NativeGroupMixer {
    #[napi(constructor)]
    pub fn new(owner: String) -> Self {
        Self {
            inner: GroupMixerEngine::new(owner),
        }
    }

    #[napi]
    pub fn mix_frame(
        &mut self,
        owner_pcm: Int16Array,
        guest_ids: Vec<String>,
        guest_pcms: Vec<Int16Array>,
        at_ms: f64,
    ) -> NativeGroupMixOutput {
        let owner_slice: &[i16] = owner_pcm.as_ref();
        let guest_slices: Vec<&[i16]> = guest_pcms.iter().map(|g| g.as_ref()).collect();
        let res = self
            .inner
            .mix_frame(owner_slice, &guest_ids, &guest_slices, at_ms);
        NativeGroupMixOutput {
            mixed_pcm: Int16Array::new(res.mixed_pcm),
            active_speakers: res.active_speakers,
            owner_rms: res.owner_rms as f64,
            simultaneous: res.simultaneous,
        }
    }

    #[napi]
    pub fn dominant_speaker(&self, from_ms: f64, to_ms: f64) -> Option<String> {
        self.inner.dominant_speaker(from_ms, to_ms)
    }

    #[napi]
    pub fn reset(&mut self) {
        self.inner.reset();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine_frame(freq_hz: f32, amp: f32, len: usize) -> Vec<i16> {
        (0..len)
            .map(|i| {
                let t = i as f32 / 16_000.0;
                ((2.0 * std::f32::consts::PI * freq_hz * t).sin() * amp)
                    .clamp(i16::MIN as f32, i16::MAX as f32) as i16
            })
            .collect()
    }

    #[test]
    fn mixes_with_int16_saturation() {
        let mut mixer = GroupMixerEngine::new("owner".to_string());
        let owner = vec![30_000_i16; 160];
        let guest = vec![20_000_i16; 160];
        let ids = vec!["guest_mom".to_string()];
        let out = mixer.mix_frame(&owner, &ids, &[guest.as_slice()], 100.0);
        assert_eq!(out.mixed_pcm.len(), 160);
        assert_eq!(out.mixed_pcm[0], i16::MAX);

        let neg_owner = vec![-30_000_i16; 160];
        let neg_guest = vec![-20_000_i16; 160];
        let out2 = mixer.mix_frame(&neg_owner, &ids, &[neg_guest.as_slice()], 110.0);
        assert_eq!(out2.mixed_pcm[0], i16::MIN);
    }

    #[test]
    fn adaptive_noise_floor_ignores_steady_hvac_and_attributes_speech() {
        let mut mixer = GroupMixerEngine::new("owner".to_string());
        let ids = vec!["guest_mom".to_string()];
        let quiet = vec![0_i16; 160];
        let hvac = sine_frame(300.0, 380.0, 160); // steady low hum below speech threshold
        let mom_voice = sine_frame(260.0, 6_000.0, 160);

        for i in 0..20 {
            mixer.mix_frame(&quiet, &ids, &[hvac.as_slice()], (i * 10) as f64);
        }
        assert_eq!(mixer.dominant_speaker(0.0, 200.0), None);

        for i in 20..40 {
            let r = mixer.mix_frame(&quiet, &ids, &[mom_voice.as_slice()], (i * 10) as f64);
            assert_eq!(r.active_speakers, vec!["guest_mom".to_string()]);
        }
        assert_eq!(
            mixer.dominant_speaker(200.0, 400.0),
            Some("guest_mom".to_string())
        );
    }

    #[test]
    fn rejects_high_frequency_hiss_outside_speech_zcr_band() {
        let mut mixer = GroupMixerEngine::new("owner".to_string());
        // Alternating +/- 5000 has ZCR = 1.0 (8 kHz Nyquist hiss, not human speech)
        let hiss: Vec<i16> = (0..160)
            .map(|i| if i % 2 == 0 { 5_000 } else { -5_000 })
            .collect();
        let out = mixer.mix_frame(&hiss, &[], &[], 100.0);
        assert!(out.active_speakers.is_empty());
        assert_eq!(mixer.dominant_speaker(0.0, 200.0), None);
    }

    #[test]
    fn fails_closed_on_simultaneous_double_talk() {
        let mut mixer = GroupMixerEngine::new("owner".to_string());
        let ids = vec!["guest_mom".to_string()];
        let sam = sine_frame(160.0, 5_000.0, 160);
        let mom = sine_frame(260.0, 5_000.0, 160);
        for i in 0..20 {
            let r = mixer.mix_frame(&sam, &ids, &[mom.as_slice()], (i * 10) as f64);
            assert!(r.simultaneous);
        }
        // Both spoke 200 ms -> fail closed (None -> [unclear])
        assert_eq!(mixer.dominant_speaker(0.0, 200.0), None);
    }

    #[test]
    fn prunes_entries_older_than_60s() {
        let mut mixer = GroupMixerEngine::new("owner".to_string());
        let sam = sine_frame(160.0, 5_000.0, 160);
        mixer.mix_frame(&sam, &[], &[], 1_000.0);
        mixer.mix_frame(&vec![0_i16; 160], &[], &[], 70_000.0);
        assert_eq!(mixer.dominant_speaker(0.0, 5_000.0), None);
    }

    #[test]
    fn property_group_mixer_saturates_without_overflow_across_5000_frames() {
        let mut mixer = GroupMixerEngine::new("owner".to_string());
        let mut state: u64 = 0x6200_F123_2026_0007;
        let mut next_u64 = || {
            state = state.wrapping_add(0x9e3779b97f4a7c15);
            let mut z = state;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
            z ^ (z >> 31)
        };
        let ids = vec![
            "g1".to_string(),
            "g2".to_string(),
            "g3".to_string(),
            "g4".to_string(),
        ];
        for i in 0..5_000u64 {
            let len = match next_u64() % 4 {
                0 => 0,
                1 => 1,
                _ => 160,
            };
            let extreme = (i % 7) == 0;
            let owner: Vec<i16> = if extreme {
                vec![if i % 2 == 0 { i16::MAX } else { i16::MIN }; len]
            } else {
                (0..len).map(|_| next_u64() as i16).collect()
            };
            let g_count = (next_u64() % 5) as usize;
            let mut guests: Vec<Vec<i16>> = Vec::with_capacity(g_count);
            for g in 0..g_count {
                let glen = if (next_u64() % 5) == 0 { 80 } else { len };
                let pcm = if extreme {
                    vec![if (i + g as u64) % 2 == 0 { i16::MAX } else { i16::MIN }; glen]
                } else {
                    (0..glen).map(|_| next_u64() as i16).collect()
                };
                guests.push(pcm);
            }
            let refs: Vec<&[i16]> = guests.iter().map(|v| v.as_slice()).collect();
            let res = mixer.mix_frame(&owner, &ids[..g_count], &refs, (i * 10) as f64);
            assert_eq!(res.mixed_pcm.len(), owner.len());
            assert!(res.owner_rms.is_finite() && res.owner_rms >= 0.0);
            assert_eq!(res.simultaneous, res.active_speakers.len() >= 2);
        }
    }
}
