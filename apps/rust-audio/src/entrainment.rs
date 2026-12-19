//! Closed-Loop Vocal Entrainment (Acoustic Mirroring) Controller.
//!
//! Humans subtly align to their conversation partner's speaking pace, loudness, and
//! vocal intimacy (spectral tilt / warmth) — e.g. softening and slowing slightly when
//! someone whispers late at night, or matching energetic cadence without over-exaggerating.
//!
//! Tracks the caller's rolling acoustic baseline and emits bounded, smooth TTS modulation
//! targets for `PostTtsProcessor`, `NativeTempoStretcher`, and `NativeDuplexMixer`:
//! - `tempo_ratio` clamped strictly to `[0.92, 1.08]`
//! - `gain_trim_db` clamped strictly to `[-4.5, +2.5]` dB
//! - `warmth_shelf_db` clamped strictly to `[0.0, +3.5]` dB (low-shelf warmth for quiet/intimate speech)
//! - `intimacy_mode`: true when caller speaks softly + close-mic'd + breathy.

use napi_derive::napi;

const DEFAULT_SPEECH_RATE_SPS: f32 = 4.2; // typical conversational English syllables/s
const DEFAULT_CALLER_ENERGY_DB: f32 = -24.0;

#[derive(Clone, Debug)]
pub struct EntrainmentTargets {
    /// Bounded WSOLA tempo multiplier (0.92..1.08)
    pub tempo_ratio: f32,
    /// Bounded output loudness trim in dB (-4.5..+2.5)
    pub gain_trim_db: f32,
    /// Low-shelf warmth boost in dB (0.0..+3.5) for quiet/close-mic intimacy
    pub warmth_shelf_db: f32,
    /// True when caller is speaking softly/intimately (whisper / late-night)
    pub intimacy_mode: bool,
    /// Smoothed caller energy (dBFS)
    pub caller_energy_db: f32,
    /// Smoothed caller speech rate (syllables/s)
    pub caller_speech_rate: f32,
}

pub struct VocalEntrainer {
    /// Coupling strength (0..1, default 0.35 = subtle human mirroring, never mimicry)
    coupling: f32,
    caller_energy_db: f32,
    caller_speech_rate: f32,
    caller_breathiness: f32,
    caller_proximity: f32,
    observations: u32,

    tempo_ratio: f32,
    gain_trim_db: f32,
    warmth_shelf_db: f32,
}

impl VocalEntrainer {
    pub fn new(coupling: f32) -> Self {
        Self {
            coupling: coupling.clamp(0.0, 0.8),
            caller_energy_db: DEFAULT_CALLER_ENERGY_DB,
            caller_speech_rate: DEFAULT_SPEECH_RATE_SPS,
            caller_breathiness: 0.15,
            caller_proximity: 0.65,
            observations: 0,
            tempo_ratio: 1.0,
            gain_trim_db: 0.0,
            warmth_shelf_db: 0.0,
        }
    }

    pub fn reset(&mut self) {
        self.caller_energy_db = DEFAULT_CALLER_ENERGY_DB;
        self.caller_speech_rate = DEFAULT_SPEECH_RATE_SPS;
        self.caller_breathiness = 0.15;
        self.caller_proximity = 0.65;
        self.observations = 0;
        self.tempo_ratio = 1.0;
        self.gain_trim_db = 0.0;
        self.warmth_shelf_db = 0.0;
    }

    /// Observe a voiced caller turn/segment and update smoothed entrainment targets.
    pub fn observe_caller(
        &mut self,
        energy_db: f32,
        speech_rate_sps: f32,
        breathiness: f32,
        mic_proximity: f32,
    ) -> EntrainmentTargets {
        let alpha = if self.observations < 3 { 0.35 } else { 0.18 };
        self.observations = self.observations.saturating_add(1);

        if energy_db.is_finite() && (-60.0..=-4.0).contains(&energy_db) {
            self.caller_energy_db =
                (1.0 - alpha) * self.caller_energy_db + alpha * energy_db;
        }
        if speech_rate_sps.is_finite() && (1.5..=8.5).contains(&speech_rate_sps) {
            self.caller_speech_rate =
                (1.0 - alpha) * self.caller_speech_rate + alpha * speech_rate_sps;
        }
        if breathiness.is_finite() {
            self.caller_breathiness =
                (1.0 - alpha) * self.caller_breathiness + alpha * breathiness.clamp(0.0, 1.0);
        }
        if mic_proximity.is_finite() {
            self.caller_proximity =
                (1.0 - alpha) * self.caller_proximity + alpha * mic_proximity.clamp(0.0, 1.0);
        }

        // Tempo alignment: partial convergence toward caller's relative speaking rate
        let rate_ratio = (self.caller_speech_rate / DEFAULT_SPEECH_RATE_SPS).clamp(0.75, 1.30);
        let target_tempo = (1.0 + (rate_ratio - 1.0) * self.coupling).clamp(0.92, 1.08);
        self.tempo_ratio = 0.7 * self.tempo_ratio + 0.3 * target_tempo;

        // Loudness alignment: soften cleanly when caller speaks quietly, gentle boost if loud
        let energy_delta = self.caller_energy_db - DEFAULT_CALLER_ENERGY_DB;
        let target_gain_db = (energy_delta * self.coupling * 0.65).clamp(-4.5, 2.5);
        self.gain_trim_db = 0.7 * self.gain_trim_db + 0.3 * target_gain_db;

        // Intimacy warmth: quiet + breathy + close-mic caller -> add warm proximity low-shelf
        let quiet_score = ((-28.0 - self.caller_energy_db) / 14.0).clamp(0.0, 1.0);
        let intimacy_score = quiet_score * (0.5 + 0.5 * self.caller_breathiness) * self.caller_proximity;
        let target_warmth = (intimacy_score * 3.5).clamp(0.0, 3.5);
        self.warmth_shelf_db = 0.75 * self.warmth_shelf_db + 0.25 * target_warmth;

        self.targets()
    }

    pub fn targets(&self) -> EntrainmentTargets {
        EntrainmentTargets {
            tempo_ratio: self.tempo_ratio.clamp(0.92, 1.08),
            gain_trim_db: self.gain_trim_db.clamp(-4.5, 2.5),
            warmth_shelf_db: self.warmth_shelf_db.clamp(0.0, 3.5),
            intimacy_mode: self.caller_energy_db < -31.0 && self.caller_proximity > 0.45,
            caller_energy_db: self.caller_energy_db,
            caller_speech_rate: self.caller_speech_rate,
        }
    }
}

#[napi(object)]
pub struct NativeEntrainmentTargets {
    pub tempo_ratio: f64,
    pub gain_trim_db: f64,
    pub warmth_shelf_db: f64,
    pub intimacy_mode: bool,
    pub caller_energy_db: f64,
    pub caller_speech_rate: f64,
}

impl From<EntrainmentTargets> for NativeEntrainmentTargets {
    fn from(t: EntrainmentTargets) -> Self {
        Self {
            tempo_ratio: t.tempo_ratio as f64,
            gain_trim_db: t.gain_trim_db as f64,
            warmth_shelf_db: t.warmth_shelf_db as f64,
            intimacy_mode: t.intimacy_mode,
            caller_energy_db: t.caller_energy_db as f64,
            caller_speech_rate: t.caller_speech_rate as f64,
        }
    }
}

#[napi]
pub struct NativeVocalEntrainer {
    inner: VocalEntrainer,
}

#[napi]
impl NativeVocalEntrainer {
    #[napi(constructor)]
    pub fn new(coupling: Option<f64>) -> Self {
        Self {
            inner: VocalEntrainer::new(coupling.unwrap_or(0.35) as f32),
        }
    }

    #[napi]
    pub fn observe_caller(
        &mut self,
        energy_db: f64,
        speech_rate_sps: f64,
        breathiness: f64,
        mic_proximity: f64,
    ) -> NativeEntrainmentTargets {
        self.inner
            .observe_caller(
                energy_db as f32,
                speech_rate_sps as f32,
                breathiness as f32,
                mic_proximity as f32,
            )
            .into()
    }

    #[napi]
    pub fn get_targets(&self) -> NativeEntrainmentTargets {
        self.inner.targets().into()
    }

    #[napi]
    pub fn reset(&mut self) {
        self.inner.reset();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn softens_and_slows_for_quiet_late_night_caller() {
        let mut e = VocalEntrainer::new(0.4);
        let mut last = e.targets();
        for _ in 0..8 {
            last = e.observe_caller(-38.0, 3.0, 0.6, 0.85);
        }
        assert!(last.intimacy_mode);
        assert!(last.gain_trim_db < -1.5 && last.gain_trim_db >= -4.5);
        assert!(last.tempo_ratio < 0.98 && last.tempo_ratio >= 0.92);
        assert!(last.warmth_shelf_db > 1.0 && last.warmth_shelf_db <= 3.5);
    }

    #[test]
    fn stays_strictly_bounded_for_extreme_inputs() {
        let mut e = VocalEntrainer::new(0.8);
        for _ in 0..20 {
            let t = e.observe_caller(-5.0, 8.5, 0.0, 1.0);
            assert!((0.92..=1.08).contains(&t.tempo_ratio));
            assert!((-4.5..=2.5).contains(&t.gain_trim_db));
            assert!((0.0..=3.5).contains(&t.warmth_shelf_db));
        }
    }
}
