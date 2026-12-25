//! Audio-Native Acoustic End-of-Turn (EOT) Engine.
//!
//! Predicts whether a caller has finished their turn by fusing:
//! 1. Optional ONNX acoustic EOT model (e.g. Smart Turn v2/v3 `.onnx` over trailing raw PCM)
//!    via `ort`, when configured.
//! 2. Deterministic prosodic turn-end cues extracted by `apps/rust-audio`:
//!    - Terminal F0 slope (falling declarative or sharp rising question vs. flat hold)
//!    - Final-syllable lengthening ratio (>1.30 indicates pre-boundary lengthening)
//!    - Glottal creak / vocal fry at phrase finality
//!    - Trailing energy decay (dB/s)
//!    - **Post-pause sharp inhale** (strong hold signal — caller is taking a breath to continue!)
//! 3. WebRTC transport jitter/RTT compensation so cellular latency never triggers talk-over.

#[cfg(feature = "napi")]
use crate::whisper_mel::{compute_whisper_log_mel_80x800, WHISPER_N_FRAMES, WHISPER_N_MELS};
#[cfg(feature = "napi")]
use napi::bindgen_prelude::*;
#[cfg(feature = "napi")]
use napi_derive::napi;
#[cfg(feature = "napi")]
use std::collections::HashMap;
#[cfg(feature = "napi")]
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex, OnceLock,
};

#[cfg(feature = "napi")]
type SharedOnnxSession = Arc<Mutex<ort::session::Session>>;

#[cfg(feature = "napi")]
fn shared_eot_sessions() -> &'static Mutex<HashMap<String, SharedOnnxSession>> {
    static CACHE: OnceLock<Mutex<HashMap<String, SharedOnnxSession>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Clone, Debug)]
pub struct AcousticEotInput {
    pub terminal_f0_slope_hz_per_s: f32,
    pub energy_trend_db_per_s: f32,
    pub final_syllable_lengthening: f32,
    pub glottal_creak_index: f32,
    pub has_trailing_inhale: bool,
    pub silence_ms: f32,
    pub voiced_ms: f32,
    /// Optional semantic/text EOT probability (0..1) to fuse with acoustics
    pub text_eot_prob: Option<f32>,
    /// Optional WebRTC round-trip time in ms for network-jitter patience compensation
    pub webrtc_rtt_ms: Option<f32>,
    /// Optional WebRTC jitter in ms
    pub webrtc_jitter_ms: Option<f32>,
    /// Channel hint: "web" | "ios" | "sip"
    pub is_sip: bool,
}

#[derive(Clone, Debug)]
pub struct AcousticEotDecision {
    pub probability: f32,
    pub threshold: f32,
    pub end_turn: bool,
    pub recommended_wait_ms: u32,
    pub source: &'static str,
    pub reason: &'static str,
}

#[derive(Clone)]
pub struct AcousticEotEngine {
    threshold: f32,
    sip_threshold: f32,
    #[cfg(feature = "napi")]
    onnx_session: Option<SharedOnnxSession>,
    #[cfg(feature = "napi")]
    onnx_expects_mel_3d: Arc<AtomicBool>,
    using_onnx: bool,
}

impl AcousticEotEngine {
    pub fn new(threshold: f32, sip_threshold: f32, onnx_model_path: Option<&str>) -> Self {
        #[cfg(feature = "napi")]
        let (onnx_session, using_onnx) = Self::try_load_onnx(onnx_model_path);
        #[cfg(not(feature = "napi"))]
        let using_onnx = {
            let _ = onnx_model_path;
            false
        };

        Self {
            threshold: threshold.clamp(0.25, 0.90),
            sip_threshold: sip_threshold.clamp(0.30, 0.92),
            #[cfg(feature = "napi")]
            onnx_session,
            #[cfg(feature = "napi")]
            onnx_expects_mel_3d: Arc::new(AtomicBool::new(true)),
            using_onnx,
        }
    }

    #[cfg(feature = "napi")]
    fn try_load_onnx(path: Option<&str>) -> (Option<SharedOnnxSession>, bool) {
        let Some(p) = path else {
            return (None, false);
        };
        let trimmed = p.trim();
        if trimmed.is_empty() || !std::path::Path::new(trimmed).exists() {
            return (None, false);
        }
        if let Ok(cache) = shared_eot_sessions().lock() {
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
                if let Ok(mut cache) = shared_eot_sessions().lock() {
                    cache.insert(trimmed.to_string(), Arc::clone(&shared));
                }
                (Some(shared), true)
            }
            Err(_) => (None, false),
        }
    }

    /// Evaluate turn finality from prosodic/acoustic cues (and optional trailing PCM for ONNX).
    pub fn evaluate(&mut self, input: &AcousticEotInput, trailing_pcm: Option<&[f32]>) -> AcousticEotDecision {
        let thresh = if input.is_sip {
            self.sip_threshold
        } else {
            self.threshold
        };

        // Network-jitter patience bonus: cellular RTT spikes >120 ms add bounded grace
        let rtt_ms = input.webrtc_rtt_ms.unwrap_or(0.0).clamp(0.0, 1200.0);
        let jitter_ms = input.webrtc_jitter_ms.unwrap_or(0.0).clamp(0.0, 400.0);
        let net_bonus_ms = if rtt_ms > 120.0 || jitter_ms > 30.0 {
            (((rtt_ms - 120.0).max(0.0) * 0.55) + jitter_ms * 1.5).clamp(0.0, 450.0)
        } else {
            0.0
        };

        // Not enough voiced speech yet -> hold turn
        let min_voiced = if input.is_sip { 220.0 } else { 120.0 };
        if input.voiced_ms < min_voiced {
            return AcousticEotDecision {
                probability: 0.12,
                threshold: thresh,
                end_turn: false,
                recommended_wait_ms: (900.0 + net_bonus_ms).round() as u32,
                source: "prosodic_acoustic_eot",
                reason: "insufficient_voiced_speech",
            };
        }

        // Sharp post-pause inhale is one of the strongest human "I'm still talking" cues!
        if input.has_trailing_inhale && input.silence_ms < 1400.0 {
            return AcousticEotDecision {
                probability: 0.15,
                threshold: thresh,
                end_turn: false,
                recommended_wait_ms: (1350.0 + net_bonus_ms).round() as u32,
                source: "prosodic_acoustic_eot",
                reason: "trailing_inhale_hold",
            };
        }

        // Prosodic score (0..1)
        let mut score = 0.34f32;
        let mut reason = "prosodic_balanced";

        // 1. Silence contribution (adjusted for network RTT so lag isn't misread as silence)
        let effective_silence = (input.silence_ms - net_bonus_ms * 0.5).max(0.0);
        if effective_silence >= 850.0 {
            score += 0.28;
        } else if effective_silence >= 450.0 {
            score += 0.17;
        } else if effective_silence >= 220.0 {
            score += 0.08;
        } else {
            score -= 0.14;
        }

        // 2. Terminal F0 contour:
        //    - Falling declarative (<-45 Hz/s) or crisp rising question (>+60 Hz/s) -> turn end
        //    - Flat mid-level holding pitch (-18..+18 Hz/s) with short silence -> hold
        let f0_slope = input.terminal_f0_slope_hz_per_s;
        if f0_slope <= -45.0 {
            score += 0.20;
            reason = "falling_declarative_f0";
        } else if f0_slope >= 60.0 {
            score += 0.16;
            reason = "rising_question_f0";
        } else if f0_slope.abs() < 18.0 && effective_silence < 650.0 {
            score -= 0.12;
            reason = "flat_holding_pitch";
        }

        // 3. Final-syllable lengthening (>1.30x utterance mean)
        if input.final_syllable_lengthening >= 1.32 {
            score += 0.12;
        }

        // 4. Glottal creak / vocal fry at phrase finality
        if input.glottal_creak_index >= 0.35 {
            score += 0.07;
        }

        // 5. Energy decay into silence
        if input.energy_trend_db_per_s <= -12.0 {
            score += 0.08;
        } else if input.energy_trend_db_per_s >= 6.0 {
            score -= 0.10;
        }

        let mut prob = score.clamp(0.02, 0.98);
        let mut source: &'static str = "prosodic_acoustic_eot";

        // Optional ONNX acoustic EOT inference:
        // Smart-Turn v3.x expects `[1, 80, 800]` Whisper log-Mel spectrogram; legacy v2 expects `[1, N]` PCM.
        #[cfg(feature = "napi")]
        if let (Some(ref shared_session), Some(pcm)) = (&self.onnx_session, trailing_pcm) {
            if pcm.len() >= 1600 {
                let mut raw_prob: Option<f32> = None;
                let expects_mel = self.onnx_expects_mel_3d.load(Ordering::Relaxed);
                if expects_mel {
                    let mel = compute_whisper_log_mel_80x800(pcm);
                    if let Ok(tensor) = ort::value::Tensor::from_array((
                        vec![1i64, WHISPER_N_MELS as i64, WHISPER_N_FRAMES as i64],
                        mel.into_boxed_slice(),
                    )) {
                        if let Ok(mut session) = shared_session.lock() {
                            match session.run(ort::inputs![tensor]) {
                                Ok(outputs) => {
                                    if let Some((_, val)) = outputs.iter().next() {
                                        if let Ok((_, data)) = val.try_extract_tensor::<f32>() {
                                            raw_prob = data.last().copied();
                                        }
                                    }
                                }
                                Err(_) => {
                                    self.onnx_expects_mel_3d.store(false, Ordering::Relaxed);
                                }
                            }
                        }
                    }
                }
                if raw_prob.is_none() && !self.onnx_expects_mel_3d.load(Ordering::Relaxed) {
                    if let Ok(tensor) = ort::value::Tensor::from_array((
                        vec![1i64, pcm.len() as i64],
                        pcm.to_vec().into_boxed_slice(),
                    )) {
                        if let Ok(mut session) = shared_session.lock() {
                            if let Ok(outputs) = session.run(ort::inputs![tensor]) {
                                if let Some((_, val)) = outputs.iter().next() {
                                    if let Ok((_, data)) = val.try_extract_tensor::<f32>() {
                                        raw_prob = data.last().copied();
                                    }
                                }
                            }
                        }
                    }
                }
                if let Some(raw) = raw_prob {
                    let onnx_p = if (0.0..=1.0).contains(&raw) {
                        raw
                    } else {
                        1.0 / (1.0 + (-raw).exp())
                    };
                    // Fuse 65% ONNX acoustic model + 35% explicit prosodic cues
                    prob = (0.65 * onnx_p + 0.35 * prob).clamp(0.02, 0.98);
                    source = "onnx_acoustic_eot";
                    reason = "onnx_fused_acoustic_eot";
                }
            }
        }
        #[cfg(not(feature = "napi"))]
        let _ = trailing_pcm;

        // Optional fusion with text/semantic EOT probability
        if let Some(tp) = input.text_eot_prob {
            if tp.is_finite() {
                prob = (0.55 * prob + 0.45 * tp.clamp(0.0, 1.0)).clamp(0.02, 0.98);
            }
        }

        let end_turn = prob >= thresh;
        let base_wait = if end_turn {
            // Confident turn end: target snappy human 180-280 ms gap
            (280.0 - (prob - thresh) * 250.0).clamp(160.0, 320.0)
        } else {
            // Holding the floor: wait longer proportional to uncertainty
            (650.0 + (thresh - prob) * 1800.0).clamp(550.0, 2200.0)
        };
        let recommended_wait_ms = (base_wait + net_bonus_ms).round() as u32;

        AcousticEotDecision {
            probability: prob,
            threshold: thresh,
            end_turn,
            recommended_wait_ms,
            source,
            reason,
        }
    }

    pub fn is_using_onnx(&self) -> bool {
        self.using_onnx
    }
}

// ============================================================================
// NAPI BINDINGS
// ============================================================================

#[cfg(feature = "napi")]
#[napi(object)]
pub struct NativeAcousticEotInput {
    pub terminal_f0_slope_hz_per_s: f64,
    pub energy_trend_db_per_s: f64,
    pub final_syllable_lengthening: f64,
    pub glottal_creak_index: f64,
    pub has_trailing_inhale: bool,
    pub silence_ms: f64,
    pub voiced_ms: f64,
    pub text_eot_prob: Option<f64>,
    pub webrtc_rtt_ms: Option<f64>,
    pub webrtc_jitter_ms: Option<f64>,
    pub is_sip: Option<bool>,
}

#[cfg(feature = "napi")]
#[napi(object)]
pub struct NativeAcousticEotDecision {
    pub probability: f64,
    pub threshold: f64,
    pub end_turn: bool,
    pub recommended_wait_ms: u32,
    pub source: String,
    pub reason: String,
}

#[cfg(feature = "napi")]
#[napi]
pub struct NativeAcousticEot {
    inner: AcousticEotEngine,
}

#[cfg(feature = "napi")]
pub struct AcousticEotTask {
    engine: AcousticEotEngine,
    input: AcousticEotInput,
    trailing_pcm: Option<Vec<f32>>,
}

#[cfg(feature = "napi")]
#[napi]
impl Task for AcousticEotTask {
    type Output = AcousticEotDecision;
    type JsValue = NativeAcousticEotDecision;

    fn compute(&mut self) -> Result<Self::Output> {
        Ok(self
            .engine
            .evaluate(&self.input, self.trailing_pcm.as_deref()))
    }

    fn resolve(&mut self, _env: Env, d: Self::Output) -> Result<Self::JsValue> {
        Ok(NativeAcousticEotDecision {
            probability: d.probability as f64,
            threshold: d.threshold as f64,
            end_turn: d.end_turn,
            recommended_wait_ms: d.recommended_wait_ms,
            source: d.source.to_string(),
            reason: d.reason.to_string(),
        })
    }
}

#[cfg(feature = "napi")]
fn to_rust_eot_input(input: NativeAcousticEotInput) -> AcousticEotInput {
    AcousticEotInput {
        terminal_f0_slope_hz_per_s: input.terminal_f0_slope_hz_per_s as f32,
        energy_trend_db_per_s: input.energy_trend_db_per_s as f32,
        final_syllable_lengthening: input.final_syllable_lengthening as f32,
        glottal_creak_index: input.glottal_creak_index as f32,
        has_trailing_inhale: input.has_trailing_inhale,
        silence_ms: input.silence_ms as f32,
        voiced_ms: input.voiced_ms as f32,
        text_eot_prob: input.text_eot_prob.map(|v| v as f32),
        webrtc_rtt_ms: input.webrtc_rtt_ms.map(|v| v as f32),
        webrtc_jitter_ms: input.webrtc_jitter_ms.map(|v| v as f32),
        is_sip: input.is_sip.unwrap_or(false),
    }
}

#[cfg(feature = "napi")]
#[napi]
impl NativeAcousticEot {
    #[napi(constructor)]
    pub fn new(
        threshold: Option<f64>,
        sip_threshold: Option<f64>,
        onnx_model_path: Option<String>,
    ) -> Self {
        Self {
            inner: AcousticEotEngine::new(
                threshold.unwrap_or(0.58) as f32,
                sip_threshold.unwrap_or(0.65) as f32,
                onnx_model_path.as_deref(),
            ),
        }
    }

    #[napi]
    pub fn evaluate(
        &mut self,
        input: NativeAcousticEotInput,
        trailing_pcm: Option<Float32Array>,
    ) -> NativeAcousticEotDecision {
        let rust_in = to_rust_eot_input(input);
        let d = self
            .inner
            .evaluate(&rust_in, trailing_pcm.as_ref().map(|a| a.as_ref()));
        NativeAcousticEotDecision {
            probability: d.probability as f64,
            threshold: d.threshold as f64,
            end_turn: d.end_turn,
            recommended_wait_ms: d.recommended_wait_ms,
            source: d.source.to_string(),
            reason: d.reason.to_string(),
        }
    }

    /// Run Whisper Mel + Smart-Turn v3.2 ONNX inference on the libuv worker pool (0 ms main-loop stall).
    #[napi]
    pub fn evaluate_async(
        &self,
        input: NativeAcousticEotInput,
        trailing_pcm: Option<Float32Array>,
    ) -> AsyncTask<AcousticEotTask> {
        AsyncTask::new(AcousticEotTask {
            engine: self.inner.clone(),
            input: to_rust_eot_input(input),
            trailing_pcm: trailing_pcm.map(|a| a.as_ref().to_vec()),
        })
    }

    #[napi]
    pub fn is_using_onnx(&self) -> bool {
        self.inner.is_using_onnx()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ends_turn_quickly_on_falling_f0_lengthening_and_decay() {
        let mut engine = AcousticEotEngine::new(0.58, 0.65, None);
        let d = engine.evaluate(
            &AcousticEotInput {
                terminal_f0_slope_hz_per_s: -95.0,
                energy_trend_db_per_s: -18.0,
                final_syllable_lengthening: 1.45,
                glottal_creak_index: 0.4,
                has_trailing_inhale: false,
                silence_ms: 280.0,
                voiced_ms: 950.0,
                text_eot_prob: None,
                webrtc_rtt_ms: Some(40.0),
                webrtc_jitter_ms: Some(5.0),
                is_sip: false,
            },
            None,
        );
        assert!(d.end_turn, "Expected end_turn=true, got p={:.3}", d.probability);
        assert!(d.recommended_wait_ms <= 300);
    }

    #[test]
    fn holds_turn_when_post_pause_inhale_detected() {
        let mut engine = AcousticEotEngine::new(0.58, 0.65, None);
        let d = engine.evaluate(
            &AcousticEotInput {
                terminal_f0_slope_hz_per_s: -60.0,
                energy_trend_db_per_s: -15.0,
                final_syllable_lengthening: 1.2,
                glottal_creak_index: 0.1,
                has_trailing_inhale: true,
                silence_ms: 450.0,
                voiced_ms: 1100.0,
                text_eot_prob: Some(0.85),
                webrtc_rtt_ms: None,
                webrtc_jitter_ms: None,
                is_sip: false,
            },
            None,
        );
        assert!(!d.end_turn, "Expected inhale to force hold_turn");
        assert_eq!(d.reason, "trailing_inhale_hold");
        assert!(d.recommended_wait_ms >= 1300);
    }

    #[test]
    fn adds_patience_under_high_cellular_rtt() {
        let mut engine = AcousticEotEngine::new(0.58, 0.65, None);
        let clean = engine.evaluate(
            &AcousticEotInput {
                terminal_f0_slope_hz_per_s: -85.0,
                energy_trend_db_per_s: -15.0,
                final_syllable_lengthening: 1.35,
                glottal_creak_index: 0.3,
                has_trailing_inhale: false,
                silence_ms: 350.0,
                voiced_ms: 900.0,
                text_eot_prob: None,
                webrtc_rtt_ms: Some(40.0),
                webrtc_jitter_ms: Some(5.0),
                is_sip: false,
            },
            None,
        );
        let laggy = engine.evaluate(
            &AcousticEotInput {
                terminal_f0_slope_hz_per_s: -85.0,
                energy_trend_db_per_s: -15.0,
                final_syllable_lengthening: 1.35,
                glottal_creak_index: 0.3,
                has_trailing_inhale: false,
                silence_ms: 350.0,
                voiced_ms: 900.0,
                text_eot_prob: None,
                webrtc_rtt_ms: Some(420.0),
                webrtc_jitter_ms: Some(65.0),
                is_sip: false,
            },
            None,
        );
        assert!(
            laggy.recommended_wait_ms >= clean.recommended_wait_ms + 180,
            "Expected RTT grace bonus: clean={}ms laggy={}ms",
            clean.recommended_wait_ms,
            laggy.recommended_wait_ms
        );
    }
}
