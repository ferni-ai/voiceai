//! Streaming Paralinguistic Event Detection
//!
//! Real-time acoustic detection of non-lexical human vocal events:
//! - Sigh (sustained breathy exhalation with low voicing / falling contour)
//! - Voice crack or sob (abrupt F0 break accompanied by elevated jitter/shimmer/tremor)
//! - Genuine laugh vs nervous laugh (rhythmic energy bursts discriminated by
//!   HNR, jitter, breathiness, and inter-burst timing regularity)
//!
//! Pure streaming DSP state machine — zero heap allocations on steady frames
//! beyond bounded event ring history.

use crate::feature_extraction::VoiceQualityFeatures;

/// Detected paralinguistic vocal event kind.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ParalinguisticEventKind {
    Sigh,
    VoiceCrackOrSob,
    GenuineLaugh,
    NervousLaugh,
}

impl ParalinguisticEventKind {
    /// Stable snake_case identifier exposed across NAPI to TypeScript.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Sigh => "sigh",
            Self::VoiceCrackOrSob => "voice_crack_or_sob",
            Self::GenuineLaugh => "genuine_laugh",
            Self::NervousLaugh => "nervous_laugh",
        }
    }
}

/// A detected paralinguistic vocal event.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ParalinguisticEvent {
    pub kind: ParalinguisticEventKind,
    pub confidence: f32,
    pub timestamp_ms: u64,
    pub duration_ms: u64,
}

/// Frame-level acoustic input fed into the streaming detector.
#[derive(Debug, Clone, Copy)]
pub struct ParalinguisticFrameInput {
    pub pitch_hz: f32,
    pub pitch_confidence: f32,
    pub energy_db: f32,
    pub is_speech: bool,
    pub is_voiced: bool,
    pub voice_quality: VoiceQualityFeatures,
    pub timestamp_ms: u64,
}

const MAX_STORED_EVENTS: usize = 32;
const SIGH_COOLDOWN_MS: u64 = 1200;
const CRACK_COOLDOWN_MS: u64 = 600;
const LAUGH_COOLDOWN_MS: u64 = 1500;

/// Streaming paralinguistic event detector for a single voice session.
pub struct ParalinguisticEventDetector {
    events: Vec<ParalinguisticEvent>,

    // Sigh tracking
    sigh_start_ms: Option<u64>,
    sigh_breathiness_sum: f32,
    sigh_frames: u32,
    last_sigh_ms: u64,

    // Voice crack / sob tracking
    prev_voiced_pitch_hz: f32,
    prev_voiced_ms: u64,
    last_crack_ms: u64,

    // Rhythmic laughter burst tracking
    prev_energy_db: f32,
    in_burst: bool,
    burst_timestamps: Vec<u64>,
    burst_hnr_sum: f32,
    burst_jitter_sum: f32,
    burst_breathiness_sum: f32,
    burst_feature_count: u32,
    last_laugh_ms: u64,
}

impl Default for ParalinguisticEventDetector {
    fn default() -> Self {
        Self::new()
    }
}

impl ParalinguisticEventDetector {
    /// Create a fresh detector with pre-allocated bounded buffers.
    pub fn new() -> Self {
        Self {
            events: Vec::with_capacity(MAX_STORED_EVENTS),
            sigh_start_ms: None,
            sigh_breathiness_sum: 0.0,
            sigh_frames: 0,
            last_sigh_ms: 0,
            prev_voiced_pitch_hz: 0.0,
            prev_voiced_ms: 0,
            last_crack_ms: 0,
            prev_energy_db: -80.0,
            in_burst: false,
            burst_timestamps: Vec::with_capacity(12),
            burst_hnr_sum: 0.0,
            burst_jitter_sum: 0.0,
            burst_breathiness_sum: 0.0,
            burst_feature_count: 0,
            last_laugh_ms: 0,
        }
    }

    /// Process one streaming acoustic frame; returns the highest-priority event emitted on this frame.
    pub fn process_frame(&mut self, input: ParalinguisticFrameInput) -> Option<ParalinguisticEvent> {
        let mut emitted = None;

        if let Some(ev) = self.detect_sigh(input) {
            self.record_event(ev);
            emitted = Some(ev);
        }

        if let Some(ev) = self.detect_voice_crack_or_sob(input) {
            self.record_event(ev);
            emitted = emitted.or(Some(ev));
        }

        if let Some(ev) = self.detect_laugh(input) {
            self.record_event(ev);
            emitted = emitted.or(Some(ev));
        }

        if input.is_voiced && input.pitch_hz > 50.0 && input.pitch_confidence >= 0.35 {
            self.prev_voiced_pitch_hz = input.pitch_hz;
            self.prev_voiced_ms = input.timestamp_ms;
        }
        self.prev_energy_db = input.energy_db;

        emitted
    }

    /// All events detected since last reset (bounded to `MAX_STORED_EVENTS`).
    pub fn events(&self) -> &[ParalinguisticEvent] {
        &self.events
    }

    /// Reset all streaming state and clear recorded events.
    pub fn reset(&mut self) {
        self.events.clear();
        self.sigh_start_ms = None;
        self.sigh_breathiness_sum = 0.0;
        self.sigh_frames = 0;
        self.last_sigh_ms = 0;
        self.prev_voiced_pitch_hz = 0.0;
        self.prev_voiced_ms = 0;
        self.last_crack_ms = 0;
        self.prev_energy_db = -80.0;
        self.in_burst = false;
        self.burst_timestamps.clear();
        self.burst_hnr_sum = 0.0;
        self.burst_jitter_sum = 0.0;
        self.burst_breathiness_sum = 0.0;
        self.burst_feature_count = 0;
        self.last_laugh_ms = 0;
    }

    fn record_event(&mut self, event: ParalinguisticEvent) {
        if self.events.len() >= MAX_STORED_EVENTS {
            self.events.remove(0);
        }
        self.events.push(event);
    }

    /// Detect sustained breathy exhalation (sigh).
    fn detect_sigh(&mut self, input: ParalinguisticFrameInput) -> Option<ParalinguisticEvent> {
        let vq = input.voice_quality;
        let is_breathy_exhale = input.energy_db > -52.0
            && input.energy_db < -8.0
            && vq.breathiness >= 0.42
            && vq.hnr_db < 12.0
            && (!input.is_voiced || input.pitch_confidence < 0.55);

        if is_breathy_exhale {
            let start = *self.sigh_start_ms.get_or_insert(input.timestamp_ms);
            self.sigh_breathiness_sum += vq.breathiness;
            self.sigh_frames += 1;

            let duration_ms = input.timestamp_ms.saturating_sub(start);
            let past_cooldown = self.last_sigh_ms == 0
                || input.timestamp_ms.saturating_sub(self.last_sigh_ms) >= SIGH_COOLDOWN_MS;

            if duration_ms >= 220 && self.sigh_frames >= 8 && past_cooldown {
                let mean_breathiness = self.sigh_breathiness_sum / self.sigh_frames as f32;
                let confidence = ((mean_breathiness - 0.35) * 1.4).clamp(0.45, 0.96);
                self.last_sigh_ms = input.timestamp_ms;
                self.sigh_start_ms = None;
                self.sigh_breathiness_sum = 0.0;
                self.sigh_frames = 0;
                return Some(ParalinguisticEvent {
                    kind: ParalinguisticEventKind::Sigh,
                    confidence,
                    timestamp_ms: input.timestamp_ms,
                    duration_ms,
                });
            }
        } else {
            self.sigh_start_ms = None;
            self.sigh_breathiness_sum = 0.0;
            self.sigh_frames = 0;
        }
        None
    }

    /// Detect abrupt pitch break or vocal instability (voice crack / sob).
    fn detect_voice_crack_or_sob(
        &mut self,
        input: ParalinguisticFrameInput,
    ) -> Option<ParalinguisticEvent> {
        if !input.is_speech || self.prev_voiced_pitch_hz <= 50.0 {
            return None;
        }
        let dt_ms = input.timestamp_ms.saturating_sub(self.prev_voiced_ms);
        if dt_ms == 0 || dt_ms > 200 {
            return None;
        }
        let past_cooldown = self.last_crack_ms == 0
            || input.timestamp_ms.saturating_sub(self.last_crack_ms) >= CRACK_COOLDOWN_MS;
        if !past_cooldown {
            return None;
        }

        let vq = input.voice_quality;
        let semitone_jump = if input.pitch_hz > 50.0 {
            (12.0 * (input.pitch_hz / self.prev_voiced_pitch_hz).log2()).abs()
        } else {
            0.0
        };

        let instability = vq.jitter >= 0.035 || vq.shimmer >= 0.07 || vq.f0_tremor_depth >= 0.04;
        let abrupt_break = semitone_jump >= 5.0 && instability;
        let sob_tremor = vq.jitter >= 0.05 && vq.shimmer >= 0.09 && vq.f0_tremor_depth >= 0.035;

        if abrupt_break || sob_tremor {
            self.last_crack_ms = input.timestamp_ms;
            let severity = (semitone_jump / 12.0)
                .max(vq.jitter * 10.0)
                .max(vq.shimmer * 6.0)
                .clamp(0.45, 0.98);
            return Some(ParalinguisticEvent {
                kind: ParalinguisticEventKind::VoiceCrackOrSob,
                confidence: severity,
                timestamp_ms: input.timestamp_ms,
                duration_ms: dt_ms,
            });
        }
        None
    }

    /// Detect rhythmic laughter bursts and classify genuine vs nervous laughter.
    fn detect_laugh(&mut self, input: ParalinguisticFrameInput) -> Option<ParalinguisticEvent> {
        // Expire bursts older than 1400 ms so unrelated syllables do not merge.
        let cutoff = input.timestamp_ms.saturating_sub(1400);
        self.burst_timestamps.retain(|&ts| ts >= cutoff);
        if self.burst_timestamps.is_empty() {
            self.burst_hnr_sum = 0.0;
            self.burst_jitter_sum = 0.0;
            self.burst_breathiness_sum = 0.0;
            self.burst_feature_count = 0;
        }

        // Track syllable-like energy burst onsets (rising edge across speech threshold).
        let burst_onset = !self.in_burst
            && input.energy_db > -28.0
            && (input.energy_db - self.prev_energy_db) >= 4.0;
        let burst_offset = self.in_burst && input.energy_db < -32.0;

        if burst_onset {
            self.in_burst = true;
            let allow = self
                .burst_timestamps
                .last()
                .map(|&last| input.timestamp_ms.saturating_sub(last) >= 90)
                .unwrap_or(true);
            if allow {
                self.burst_timestamps.push(input.timestamp_ms);
            }
        } else if burst_offset {
            self.in_burst = false;
        }

        if self.in_burst && input.is_speech {
            self.burst_hnr_sum += input.voice_quality.hnr_db;
            self.burst_jitter_sum += input.voice_quality.jitter;
            self.burst_breathiness_sum += input.voice_quality.breathiness;
            self.burst_feature_count += 1;
        }

        if self.burst_timestamps.len() < 3 || self.burst_feature_count == 0 {
            return None;
        }

        let past_cooldown = self.last_laugh_ms == 0
            || input.timestamp_ms.saturating_sub(self.last_laugh_ms) >= LAUGH_COOLDOWN_MS;
        if !past_cooldown {
            return None;
        }

        let intervals: Vec<f32> = self
            .burst_timestamps
            .windows(2)
            .map(|w| w[1].saturating_sub(w[0]) as f32)
            .collect();
        let mean_ibi_ms = intervals.iter().sum::<f32>() / intervals.len() as f32;

        // Typical laughter bursts sit at ~3-7.5 Hz (130-350 ms between bursts).
        if !(125.0..=360.0).contains(&mean_ibi_ms) {
            return None;
        }

        let ibi_var = intervals
            .iter()
            .map(|&x| (x - mean_ibi_ms).powi(2))
            .sum::<f32>()
            / intervals.len() as f32;
        let ibi_cv = ibi_var.sqrt() / mean_ibi_ms.max(1.0);

        let count = self.burst_feature_count as f32;
        let mean_hnr = self.burst_hnr_sum / count;
        let mean_jitter = self.burst_jitter_sum / count;
        let mean_breathiness = self.burst_breathiness_sum / count;

        // Nervous laughter is acoustically tighter/higher-jitter, breathier, or faster & more irregular.
        let nervous_score: f32 = (if mean_jitter >= 0.032 { 0.4 } else { 0.0 })
            + (if mean_breathiness >= 0.35 { 0.3 } else { 0.0 })
            + (if mean_hnr < 8.0 { 0.25 } else { 0.0 })
            + (if mean_ibi_ms < 175.0 || ibi_cv > 0.22 { 0.25 } else { 0.0 });

        let kind = if nervous_score >= 0.55 {
            ParalinguisticEventKind::NervousLaugh
        } else {
            ParalinguisticEventKind::GenuineLaugh
        };
        let confidence = if kind == ParalinguisticEventKind::NervousLaugh {
            nervous_score.clamp(0.55, 0.95)
        } else {
            (0.65 + (mean_hnr / 40.0).clamp(0.0, 0.25) - mean_jitter * 2.0).clamp(0.55, 0.95)
        };

        let duration_ms = self
            .burst_timestamps
            .last()
            .copied()
            .unwrap_or(input.timestamp_ms)
            .saturating_sub(self.burst_timestamps[0]);
        self.last_laugh_ms = input.timestamp_ms;
        self.burst_timestamps.clear();
        self.burst_hnr_sum = 0.0;
        self.burst_jitter_sum = 0.0;
        self.burst_breathiness_sum = 0.0;
        self.burst_feature_count = 0;

        Some(ParalinguisticEvent {
            kind,
            confidence,
            timestamp_ms: input.timestamp_ms,
            duration_ms,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_vq(jitter: f32, shimmer: f32, hnr_db: f32, breathiness: f32, tremor: f32) -> VoiceQualityFeatures {
        VoiceQualityFeatures {
            jitter,
            shimmer,
            hnr_db,
            f0_tremor_hz: if tremor > 0.01 { 5.2 } else { 0.0 },
            f0_tremor_depth: tremor,
            breathiness,
            spectral_tilt_db: -8.0,
        }
    }

    #[test]
    fn detects_sustained_breathy_sigh() {
        let mut detector = ParalinguisticEventDetector::new();
        let mut emitted = None;
        for step in 0..16u64 {
            let ev = detector.process_frame(ParalinguisticFrameInput {
                pitch_hz: 0.0,
                pitch_confidence: 0.2,
                energy_db: -26.0,
                is_speech: true,
                is_voiced: false,
                voice_quality: make_vq(0.02, 0.03, 4.0, 0.68, 0.0),
                timestamp_ms: step * 25,
            });
            emitted = emitted.or(ev);
        }
        let ev = emitted.expect("expected sigh event");
        assert_eq!(ev.kind, ParalinguisticEventKind::Sigh);
        assert!(ev.confidence >= 0.45);
        assert!(ev.duration_ms >= 220);
    }

    #[test]
    fn detects_voice_crack_or_sob_on_abrupt_pitch_break_with_instability() {
        let mut detector = ParalinguisticEventDetector::new();
        detector.process_frame(ParalinguisticFrameInput {
            pitch_hz: 180.0,
            pitch_confidence: 0.9,
            energy_db: -18.0,
            is_speech: true,
            is_voiced: true,
            voice_quality: make_vq(0.01, 0.02, 22.0, 0.08, 0.0),
            timestamp_ms: 100,
        });
        let ev = detector
            .process_frame(ParalinguisticFrameInput {
                pitch_hz: 280.0, // ~7.6 semitone break
                pitch_confidence: 0.6,
                energy_db: -16.0,
                is_speech: true,
                is_voiced: true,
                voice_quality: make_vq(0.065, 0.11, 9.0, 0.3, 0.05),
                timestamp_ms: 140,
            })
            .expect("expected voice crack / sob event");
        assert_eq!(ev.kind, ParalinguisticEventKind::VoiceCrackOrSob);
        assert!(ev.confidence >= 0.45);
    }

    #[test]
    fn distinguishes_genuine_laugh_from_nervous_laugh() {
        let mut genuine_det = ParalinguisticEventDetector::new();
        let mut genuine_ev = None;
        // 3 rhythmic vocalic bursts at 220ms intervals, high HNR, low jitter
        for frame in 0..45u64 {
            let ts = frame * 20;
            let in_peak = (ts % 220) < 80;
            let ev = genuine_det.process_frame(ParalinguisticFrameInput {
                pitch_hz: if in_peak { 240.0 } else { 0.0 },
                pitch_confidence: if in_peak { 0.85 } else { 0.1 },
                energy_db: if in_peak { -14.0 } else { -42.0 },
                is_speech: in_peak,
                is_voiced: in_peak,
                voice_quality: make_vq(0.01, 0.02, 20.0, 0.12, 0.0),
                timestamp_ms: ts,
            });
            genuine_ev = genuine_ev.or(ev);
        }
        assert_eq!(
            genuine_ev.expect("expected genuine laugh").kind,
            ParalinguisticEventKind::GenuineLaugh
        );

        let mut nervous_det = ParalinguisticEventDetector::new();
        let mut nervous_ev = None;
        // 3 tight rapid breathy/jittery bursts at 150ms intervals
        for frame in 0..45u64 {
            let ts = frame * 20;
            let in_peak = (ts % 150) < 60;
            let ev = nervous_det.process_frame(ParalinguisticFrameInput {
                pitch_hz: if in_peak { 260.0 } else { 0.0 },
                pitch_confidence: if in_peak { 0.55 } else { 0.1 },
                energy_db: if in_peak { -18.0 } else { -42.0 },
                is_speech: in_peak,
                is_voiced: in_peak,
                voice_quality: make_vq(0.055, 0.08, 5.5, 0.48, 0.03),
                timestamp_ms: ts,
            });
            nervous_ev = nervous_ev.or(ev);
        }
        assert_eq!(
            nervous_ev.expect("expected nervous laugh").kind,
            ParalinguisticEventKind::NervousLaugh
        );
    }
}
