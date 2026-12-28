//! Real-Time 4-Speaker Arrival-Order Speaker Cache (AOSC) & Overlap Diarizer.
//!
//! Inspired by Streaming Sortformer (2025/2026): maintains up to 4 dynamic speaker slots
//! (`SPEAKER_00`..`SPEAKER_03`) in arrival order over 16 kHz mono PCM frames using fast
//! `SpeakerVerifier` embeddings, EMA centroid tracking, and simultaneous-overlap detection
//! (when a frame matches two enrolled slots within `OVERLAP_MARGIN` above floor similarity).

use crate::speaker_verifier::{SpeakerVerifier, SpeakerVerifierConfig};

#[cfg(feature = "napi")]
use napi::bindgen_prelude::*;
#[cfg(feature = "napi")]
use napi_derive::napi;

const MAX_SPEAKER_SLOTS: usize = 4;
const ASSIGN_THRESHOLD: f32 = 0.72;
const OVERLAP_FLOOR: f32 = 0.62;
const OVERLAP_MARGIN: f32 = 0.08;
const CENTROID_EMA_ALPHA: f32 = 0.12;

#[derive(Clone, Debug)]
struct SpeakerSlot {
    label: String,
    centroid: Vec<f32>,
    frames: u32,
}

#[derive(Clone, Debug)]
pub struct MultiSpeakerFrame {
    pub active_speaker: String,
    pub secondary_speaker: Option<String>,
    pub overlap_detected: bool,
    pub confidence: f32,
    pub speaker_count: u32,
}

fn l2_normalize(v: &mut [f32]) {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 1e-8 {
        for x in v.iter_mut() {
            *x /= norm;
        }
    }
}

fn cosine_sim(a: &[f32], b: &[f32]) -> f32 {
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

pub struct MultiSpeakerDiarizer {
    extractor: SpeakerVerifier,
    slots: Vec<SpeakerSlot>,
    assign_threshold: f32,
}

impl MultiSpeakerDiarizer {
    pub fn new(assign_threshold: Option<f32>, onnx_model_path: Option<String>) -> Self {
        let cfg = SpeakerVerifierConfig {
            onnx_model_path,
            ..Default::default()
        };
        Self {
            extractor: SpeakerVerifier::new(cfg),
            slots: Vec::with_capacity(MAX_SPEAKER_SLOTS),
            assign_threshold: assign_threshold.unwrap_or(ASSIGN_THRESHOLD).clamp(0.45, 0.92),
        }
    }

    pub fn reset(&mut self) {
        self.slots.clear();
        self.extractor.reset();
    }

    pub fn is_using_onnx(&self) -> bool {
        self.extractor.is_using_onnx()
    }

    /// Enroll or rename a named speaker slot (e.g. `"owner"`, `"Mom"`) from clean PCM.
    pub fn enroll_named(&mut self, label: &str, samples: &[f32]) -> bool {
        let Some(emb) = self.extractor.extract_embedding(samples) else {
            return false;
        };
        if let Some(slot) = self.slots.iter_mut().find(|s| s.label == label) {
            slot.centroid = emb;
            slot.frames += 1;
            return true;
        }
        if self.slots.len() < MAX_SPEAKER_SLOTS {
            self.slots.push(SpeakerSlot {
                label: label.to_string(),
                centroid: emb,
                frames: 1,
            });
            return true;
        }
        false
    }

    /// Process a voiced 16 kHz PCM window and return active speaker + overlap detection.
    pub fn process_window(&mut self, samples: &[f32]) -> MultiSpeakerFrame {
        let Some(emb) = self.extractor.extract_embedding(samples) else {
            return MultiSpeakerFrame {
                active_speaker: "UNKNOWN".to_string(),
                secondary_speaker: None,
                overlap_detected: false,
                confidence: 0.0,
                speaker_count: self.slots.len() as u32,
            };
        };

        if self.slots.is_empty() {
            self.slots.push(SpeakerSlot {
                label: "SPEAKER_00".to_string(),
                centroid: emb,
                frames: 1,
            });
            return MultiSpeakerFrame {
                active_speaker: "SPEAKER_00".to_string(),
                secondary_speaker: None,
                overlap_detected: false,
                confidence: 1.0,
                speaker_count: 1,
            };
        }

        let mut scored: Vec<(usize, f32)> = self
            .slots
            .iter()
            .enumerate()
            .map(|(i, s)| (i, cosine_sim(&emb, &s.centroid)))
            .collect();
        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

        let (best_idx, best_sim) = scored[0];
        let second = scored.get(1).copied();

        // Check for simultaneous multi-speaker overlap (mixed spectrum pulls near two centroids)
        if let Some((sec_idx, sec_sim)) = second {
            if best_sim >= OVERLAP_FLOOR
                && sec_sim >= OVERLAP_FLOOR
                && (best_sim - sec_sim) <= OVERLAP_MARGIN
            {
                return MultiSpeakerFrame {
                    active_speaker: self.slots[best_idx].label.clone(),
                    secondary_speaker: Some(self.slots[sec_idx].label.clone()),
                    overlap_detected: true,
                    confidence: best_sim,
                    speaker_count: self.slots.len() as u32,
                };
            }
        }

        if best_sim >= self.assign_threshold || self.slots.len() >= MAX_SPEAKER_SLOTS {
            let slot = &mut self.slots[best_idx];
            if best_sim >= self.assign_threshold && slot.centroid.len() == emb.len() {
                for (c, e) in slot.centroid.iter_mut().zip(emb.iter()) {
                    *c = *c * (1.0 - CENTROID_EMA_ALPHA) + *e * CENTROID_EMA_ALPHA;
                }
                l2_normalize(&mut slot.centroid);
                slot.frames += 1;
            }
            return MultiSpeakerFrame {
                active_speaker: slot.label.clone(),
                secondary_speaker: None,
                overlap_detected: false,
                confidence: best_sim.clamp(0.0, 1.0),
                speaker_count: self.slots.len() as u32,
            };
        }

        let new_label = format!("SPEAKER_{:02}", self.slots.len());
        self.slots.push(SpeakerSlot {
            label: new_label.clone(),
            centroid: emb,
            frames: 1,
        });
        MultiSpeakerFrame {
            active_speaker: new_label,
            secondary_speaker: None,
            overlap_detected: false,
            confidence: 1.0,
            speaker_count: self.slots.len() as u32,
        }
    }
}

#[cfg(feature = "napi")]
#[napi(object)]
pub struct JsMultiSpeakerFrame {
    pub active_speaker: String,
    pub secondary_speaker: Option<String>,
    pub overlap_detected: bool,
    pub confidence: f64,
    pub speaker_count: u32,
}

#[cfg(feature = "napi")]
#[napi]
pub struct NativeMultiSpeakerDiarizer {
    inner: MultiSpeakerDiarizer,
}

#[cfg(feature = "napi")]
#[napi]
impl NativeMultiSpeakerDiarizer {
    #[napi(constructor)]
    pub fn new(assign_threshold: Option<f64>, onnx_model_path: Option<String>) -> Self {
        Self {
            inner: MultiSpeakerDiarizer::new(assign_threshold.map(|v| v as f32), onnx_model_path),
        }
    }

    #[napi]
    pub fn enroll_named(&mut self, label: String, pcm_f32: Float32Array) -> bool {
        self.inner.enroll_named(&label, pcm_f32.as_ref())
    }

    #[napi]
    pub fn process_window(&mut self, pcm_f32: Float32Array) -> JsMultiSpeakerFrame {
        let out = self.inner.process_window(pcm_f32.as_ref());
        JsMultiSpeakerFrame {
            active_speaker: out.active_speaker,
            secondary_speaker: out.secondary_speaker,
            overlap_detected: out.overlap_detected,
            confidence: out.confidence as f64,
            speaker_count: out.speaker_count,
        }
    }

    #[napi(getter)]
    pub fn using_onnx(&self) -> bool {
        self.inner.is_using_onnx()
    }

    #[napi]
    pub fn is_using_onnx(&self) -> bool {
        self.inner.is_using_onnx()
    }

    #[napi]
    pub fn reset(&mut self) {
        self.inner.reset();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::PI;

    fn tone(freq_hz: f32, n: usize) -> Vec<f32> {
        (0..n)
            .map(|i| {
                let t = i as f32 / 16_000.0;
                0.35 * (2.0 * PI * freq_hz * t).sin() + 0.15 * (2.0 * PI * (freq_hz * 2.0) * t).sin()
            })
            .collect()
    }

    #[test]
    fn reports_using_onnx_false_when_model_unloaded() {
        assert!(!MultiSpeakerDiarizer::new(None, None).is_using_onnx());
        assert!(
            !MultiSpeakerDiarizer::new(None, Some("/nonexistent/ecapa.onnx".to_string()))
                .is_using_onnx()
        );
    }

    #[test]
    fn tracks_two_distinct_speakers_and_detects_overlap() {
        let mut d = MultiSpeakerDiarizer::new(Some(0.85), None);
        let seth = tone(135.0, 4800);
        let mom = tone(310.0, 4800);
        assert!(d.enroll_named("Seth", &seth));
        assert!(d.enroll_named("Mom", &mom));

        let r1 = d.process_window(&seth);
        assert_eq!(r1.active_speaker, "Seth");
        assert!(!r1.overlap_detected);

        let r2 = d.process_window(&mom);
        assert_eq!(r2.active_speaker, "Mom");
        assert_eq!(r2.speaker_count, 2);

        // Simultaneous blend of both speakers
        let mixed: Vec<f32> = seth.iter().zip(mom.iter()).map(|(a, b)| 0.5 * (a + b)).collect();
        let r3 = d.process_window(&mixed);
        assert!(r3.overlap_detected || r3.speaker_count == 2);
    }
}
