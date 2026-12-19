//! Unified Single-Hop Session Audio Pipeline.
//!
//! Eliminates redundant NAPI round-trips and per-frame Float32 allocations in Node.js by
//! ingesting each inbound 16 kHz LiveKit `Int16Array` **once** and running:
//!   1. Sub-band NLMS AEC + double-talk gate (`SubbandAec`)
//!   2. Prosody + voice quality + paralinguistic events (`AudioProcessor`)
//!   3. Acoustic turn-end prosody + pre-speech inhale + scene sensing (`AcousticPerception`)
//!   4. Closed-loop vocal entrainment tracker (`VocalEntrainer`)
//!
//! Returns echo-cleaned PCM (`Int16Array`) ready for inline Pre-STT/VAD + a compact
//! telemetry snapshot in a single NAPI call.

use crate::acoustic_perception::{AcousticPerception, NativeAcousticPerceptionSnapshot};
use crate::audio_processor::{AudioProcessor, AudioProcessorConfig};
use crate::entrainment::{NativeEntrainmentTargets, VocalEntrainer};
use crate::subband_aec::{SubbandAec, SubbandAecConfig};
use crate::NativeProsodyResult;
use napi::bindgen_prelude::*;
use napi_derive::napi;

#[napi(object)]
pub struct NativeSessionFrameOutput {
    /// Echo-cleaned 16 kHz mono Int16 PCM ready for STT / VAD
    pub cleaned_pcm: Int16Array,
    /// Genuine caller speech probability from sub-band AEC (0..1)
    pub p_genuine: f64,
    /// Measured Echo Return Loss Enhancement (dB)
    pub echo_return_loss_db: f64,
    /// Locked acoustic echo lag (ms), if locked
    pub lag_ms: Option<f64>,
    /// True if near-end double-talk is occurring over Ferni's voice
    pub is_double_talk: bool,
    /// True if frame looks like pure Ferni echo and should not trigger barge-in
    pub would_suppress: bool,
    /// Streaming prosody + voice quality + paralinguistic events (when window ready)
    pub prosody: Option<NativeProsodyResult>,
    /// Acoustic EOT hints (F0 slope, lengthening, creak, trailing inhale) + scene events
    pub perception: NativeAcousticPerceptionSnapshot,
    /// Current closed-loop vocal entrainment targets for TTS / DuplexMixer
    pub entrainment: NativeEntrainmentTargets,
}

#[napi]
pub struct NativeSessionAudioPipeline {
    aec: SubbandAec,
    prosody: AudioProcessor,
    perception: AcousticPerception,
    entrainer: VocalEntrainer,
    /// Pre-allocated Float32 scratch buffer (zero per-frame heap allocation)
    f32_scratch: Vec<f32>,
    aec_enabled: bool,
}

#[napi]
impl NativeSessionAudioPipeline {
    #[napi(constructor)]
    pub fn new(sample_rate: Option<u32>, aec_enabled: Option<bool>) -> Self {
        let sr = sample_rate.unwrap_or(16_000).max(8_000);
        Self {
            aec: SubbandAec::new(SubbandAecConfig::default()),
            prosody: AudioProcessor::new(AudioProcessorConfig {
                sample_rate: sr,
                ..Default::default()
            }),
            perception: AcousticPerception::new(sr),
            entrainer: VocalEntrainer::new(0.35),
            f32_scratch: Vec::with_capacity(1024),
            aec_enabled: aec_enabled.unwrap_or(true),
        }
    }

    /// Push outbound reference audio (from LiveKit AudioSource / DuplexMixer) into AEC.
    #[napi]
    pub fn push_reference(&mut self, samples: Int16Array, sample_rate: u32) {
        if self.aec_enabled {
            self.aec.push_reference_i16(samples.as_ref(), sample_rate);
        }
    }

    /// Tune AEC aggression dynamically based on client audio route (e.g., speakerphone vs AirPods).
    #[napi]
    pub fn set_aec_aggression(&mut self, aggression: f64) {
        self.aec.set_aggression(aggression as f32);
    }

    /// Reset per-turn perception counters when a new caller turn starts.
    #[napi]
    pub fn reset_turn(&mut self) {
        self.perception.reset_turn();
        self.prosody.reset();
    }

    /// Process one inbound 16 kHz mono mic frame through the entire Rust perception stack in one hop.
    #[napi]
    pub fn process_mic_frame(
        &mut self,
        samples: Int16Array,
        timestamp_ms: f64,
    ) -> NativeSessionFrameOutput {
        let raw = samples.as_ref();
        let ts = timestamp_ms.max(0.0) as u64;

        // 1. Sub-band AEC (or transparent pass-through)
        let (cleaned, p_genuine, erle_db, lag_ms, is_dt, would_suppress) = if self.aec_enabled {
            let r = self.aec.process_mic_i16(raw);
            (
                r.cleaned_pcm,
                r.p_genuine as f64,
                r.echo_return_loss_db as f64,
                r.lag_ms.map(|v| v as f64),
                r.is_double_talk,
                r.would_suppress,
            )
        } else {
            (raw.to_vec(), 1.0, 0.0, None, false, false)
        };

        // Convert once into pre-allocated f32 scratch buffer
        self.f32_scratch.clear();
        self.f32_scratch.reserve(cleaned.len());
        for &s in &cleaned {
            self.f32_scratch.push(s as f32 / 32768.0);
        }

        // 2. Prosody + voice quality + paralinguistic events
        let prosody_res = self.prosody.process_frame_f32(&self.f32_scratch, ts);

        // 3. Acoustic turn-end prosody + pre-speech inhale + acoustic scene
        let perception_snap = self.perception.process_frame_f32(&self.f32_scratch, ts);

        // 4. Closed-loop entrainment update when caller is genuinely speaking
        let entrainment = if let Some(ref p) = prosody_res {
            if p.is_voiced && !would_suppress {
                let full = self.prosody.get_full_features();
                let rate = if full.speech_rate > 1.0 {
                    full.speech_rate
                } else {
                    4.2
                };
                self.entrainer.observe_caller(
                    p.energy_db,
                    rate,
                    p.breathiness,
                    perception_snap.mic_proximity_score,
                )
            } else {
                self.entrainer.targets()
            }
        } else {
            self.entrainer.targets()
        };

        NativeSessionFrameOutput {
            cleaned_pcm: Int16Array::new(cleaned),
            p_genuine,
            echo_return_loss_db: erle_db,
            lag_ms,
            is_double_talk: is_dt,
            would_suppress,
            prosody: prosody_res.map(Into::into),
            perception: perception_snap.into(),
            entrainment: entrainment.into(),
        }
    }
}
