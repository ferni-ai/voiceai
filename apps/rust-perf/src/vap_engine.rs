//! 50 Hz Dual-Channel Voice Activity Projection (VAP — "256 Futures") Engine.
//!
//! Models continuous conversational turn-taking *before* silence begins by projecting the
//! joint probability distribution of caller & agent voice activity across 4 future bins
//! (`[0..200ms, 200..600ms, 600..1200ms, 1200..2000ms]` x 2 speakers = 8 bits = 256 states),
//! following Ekstedt & Skantze's Voice Activity Projection formulation.
//!
//! Dual-mode execution:
//! - **ONNX Runtime mode (`ort`)**: when an exported causal VAP `.onnx` model path is supplied,
//!   streams the rolling 2 s dual-channel feature tensor into ONNX and decodes the 256 logits.
//! - **Zero-dependency 50 Hz causal projector**: always available out-of-the-box, combining
//!   dual-channel 20 ms activity history, terminal F0 slope, energy decay velocity, trailing
//!   inhale, and turn duration into a calibrated 256-future distribution.
//!
//! Exposes canonical VAP probabilities (`p_now`, `p_future`, `p_shift`, `p_hold`,
//! `p_backchannel`, `p_interrupt`) plus `speculative_trigger` (pre-warm LLM/TTS 200-400 ms
//! *before* the caller finishes speaking).

#[cfg(feature = "napi")]
use napi::bindgen_prelude::*;
#[cfg(feature = "napi")]
use napi_derive::napi;
#[cfg(feature = "napi")]
use std::collections::HashMap;
#[cfg(feature = "napi")]
use std::sync::{Arc, Mutex, OnceLock};

#[cfg(feature = "napi")]
type SharedVapOnnx = Arc<Mutex<ort::session::Session>>;

#[cfg(feature = "napi")]
fn shared_vap_sessions() -> &'static Mutex<HashMap<String, SharedVapOnnx>> {
    static CACHE: OnceLock<Mutex<HashMap<String, SharedVapOnnx>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

const NUM_FUTURES: usize = 256; // 2^(4 bins * 2 speakers)
const HISTORY_FRAMES: usize = 100; // 100 x 20 ms = 2.0 s rolling dual-channel history

/// Per-20ms dual-channel frame input to the 50 Hz VAP engine.
#[derive(Clone, Debug, Default)]
pub struct VapStepInput {
    /// Caller voice activity probability or energy-normalized activity (0..1)
    pub caller_activity: f32,
    /// Agent voice activity probability or energy-normalized activity (0..1)
    pub agent_activity: f32,
    /// Terminal F0 slope (Hz/s; negative = falling declarative, strong positive = question)
    pub terminal_f0_slope_hz_per_s: f32,
    /// Energy trend (dB/s; negative = decaying toward turn completion)
    pub energy_trend_db_per_s: f32,
    /// Final-syllable lengthening ratio (>1.3 indicates pre-boundary lengthening)
    pub final_syllable_lengthening: f32,
    /// True if a post-pause sharp inhale was detected (strong hold cue)
    pub has_trailing_inhale: bool,
    /// Optional AirPods head gesture ("nod" | "shake" | "turned_away" | "tilt_thinking" | "neutral")
    pub head_gesture_thinking: bool,
    pub head_gesture_shake: bool,
}

/// Canonical VAP projection output derived from the 256-future probability distribution.
#[derive(Clone, Debug)]
pub struct VapProjection {
    /// Probability caller dominates the near window (0..600 ms) vs agent
    pub p_now_caller: f32,
    /// Probability caller dominates the far window (600..2000 ms) vs agent
    pub p_future_caller: f32,
    /// Predictive turn-shift probability (caller finishing -> agent taking floor)
    pub p_shift: f32,
    /// Caller floor-hold probability (mid-thought pause or continuing utterance)
    pub p_hold: f32,
    /// Exact millisecond-timed backchannel window probability (brief agent burst, caller continues)
    pub p_backchannel: f32,
    /// Imminent genuine barge-in probability while agent is speaking
    pub p_interrupt: f32,
    /// True when VAP predicts a turn handover is imminent -> pre-warm LLM/TTS early!
    pub speculative_trigger: bool,
    /// True when VAP detects a crisp backchannel slot during a long caller monologue
    pub backchannel_trigger: bool,
    /// Entropy of the 256-future distribution (nats; lower = sharper prediction)
    pub entropy: f32,
    /// Whether an external ONNX VAP model produced the logits
    pub using_onnx: bool,
}

pub struct VapEngine {
    /// Rolling 2 s dual-channel activity history: [caller, agent]
    history: [[f32; 2]; HISTORY_FRAMES],
    hist_head: usize,
    hist_len: usize,

    caller_turn_ms: f32,
    caller_silence_ms: f32,
    agent_turn_ms: f32,
    overlap_ms: f32,
    last_bc_cooldown_ms: f32,

    speculative_threshold: f32,
    backchannel_threshold: f32,

    #[cfg(feature = "napi")]
    onnx_session: Option<SharedVapOnnx>,
    cached_onnx_logits: Option<[f32; NUM_FUTURES]>,
    onnx_cache_age_frames: u32,
    using_onnx: bool,
}

impl VapEngine {
    pub fn new(
        speculative_threshold: f32,
        backchannel_threshold: f32,
        onnx_model_path: Option<&str>,
    ) -> Self {
        #[cfg(feature = "napi")]
        let (onnx_session, using_onnx) = Self::try_load_onnx(onnx_model_path);
        #[cfg(not(feature = "napi"))]
        let using_onnx = {
            let _ = onnx_model_path;
            false
        };

        Self {
            history: [[0.0; 2]; HISTORY_FRAMES],
            hist_head: 0,
            hist_len: 0,
            caller_turn_ms: 0.0,
            caller_silence_ms: 0.0,
            agent_turn_ms: 0.0,
            overlap_ms: 0.0,
            last_bc_cooldown_ms: 0.0,
            speculative_threshold: speculative_threshold.clamp(0.40, 0.90),
            backchannel_threshold: backchannel_threshold.clamp(0.30, 0.85),
            #[cfg(feature = "napi")]
            onnx_session,
            cached_onnx_logits: None,
            onnx_cache_age_frames: u32::MAX,
            using_onnx,
        }
    }

    #[cfg(feature = "napi")]
    fn try_load_onnx(path: Option<&str>) -> (Option<SharedVapOnnx>, bool) {
        let Some(p) = path else {
            return (None, false);
        };
        let trimmed = p.trim();
        if trimmed.is_empty() || !std::path::Path::new(trimmed).exists() {
            return (None, false);
        }
        if let Ok(cache) = shared_vap_sessions().lock() {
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
                if let Ok(mut cache) = shared_vap_sessions().lock() {
                    cache.insert(trimmed.to_string(), Arc::clone(&shared));
                }
                (Some(shared), true)
            }
            Err(_) => (None, false),
        }
    }

    pub fn reset(&mut self) {
        self.history = [[0.0; 2]; HISTORY_FRAMES];
        self.hist_head = 0;
        self.hist_len = 0;
        self.caller_turn_ms = 0.0;
        self.caller_silence_ms = 0.0;
        self.agent_turn_ms = 0.0;
        self.overlap_ms = 0.0;
        self.last_bc_cooldown_ms = 0.0;
        self.cached_onnx_logits = None;
        self.onnx_cache_age_frames = u32::MAX;
    }

    fn advance_state(&mut self, input: &VapStepInput) -> (bool, bool) {
        let c_act = input.caller_activity.clamp(0.0, 1.0);
        let a_act = input.agent_activity.clamp(0.0, 1.0);

        self.history[self.hist_head] = [c_act, a_act];
        self.hist_head = (self.hist_head + 1) % HISTORY_FRAMES;
        if self.hist_len < HISTORY_FRAMES {
            self.hist_len += 1;
        }

        let caller_speaking = c_act >= 0.45;
        let agent_speaking = a_act >= 0.45;

        if caller_speaking {
            self.caller_turn_ms = (self.caller_turn_ms + 20.0).min(60_000.0);
            self.caller_silence_ms = 0.0;
        } else {
            self.caller_silence_ms = (self.caller_silence_ms + 20.0).min(10_000.0);
            if self.caller_silence_ms > 2_000.0 {
                self.caller_turn_ms = 0.0;
            }
        }

        if agent_speaking {
            self.agent_turn_ms = (self.agent_turn_ms + 20.0).min(60_000.0);
        } else {
            self.agent_turn_ms = 0.0;
        }

        if caller_speaking && agent_speaking {
            self.overlap_ms = (self.overlap_ms + 20.0).min(5_000.0);
        } else {
            self.overlap_ms = 0.0;
        }

        self.last_bc_cooldown_ms = (self.last_bc_cooldown_ms - 20.0).max(0.0);
        self.onnx_cache_age_frames = self.onnx_cache_age_frames.saturating_add(1);
        (caller_speaking, agent_speaking)
    }

    /// Non-blocking 50 Hz step (~0.02 ms): uses fresh cached async ONNX logits (<= 300 ms old)
    /// when available, otherwise falls back to the calibrated causal projector without running
    /// ONNX synchronously on the Node.js event loop.
    pub fn step_20ms_nonblocking(&mut self, input: &VapStepInput) -> VapProjection {
        let (caller_speaking, agent_speaking) = self.advance_state(input);
        let (logits, used_onnx) = match self.cached_onnx_logits {
            Some(cached) if self.onnx_cache_age_frames <= 15 => (cached, true),
            _ => (
                self.compute_256_logits(input, caller_speaking, agent_speaking),
                false,
            ),
        };
        let probs = softmax_256(&logits);
        self.decode_marginals(&probs, caller_speaking, agent_speaking, used_onnx)
    }

    #[cfg(feature = "napi")]
    fn snapshot_onnx_input(&self) -> Option<(SharedVapOnnx, Vec<f32>)> {
        let shared = self.onnx_session.as_ref()?;
        let mut flat = vec![0.0f32; HISTORY_FRAMES * 2];
        let start = if self.hist_len < HISTORY_FRAMES {
            0
        } else {
            self.hist_head
        };
        for i in 0..self.hist_len {
            let pair = self.history[(start + i) % HISTORY_FRAMES];
            flat[i * 2] = pair[0];
            flat[i * 2 + 1] = pair[1];
        }
        Some((Arc::clone(shared), flat))
    }

    #[cfg(feature = "napi")]
    fn run_onnx_logits(shared_session: &SharedVapOnnx, flat: Vec<f32>) -> Option<[f32; NUM_FUTURES]> {
        let tensor = ort::value::Tensor::from_array((
            vec![1i64, HISTORY_FRAMES as i64, 2i64],
            flat.into_boxed_slice(),
        ))
        .ok()?;
        let mut session = shared_session.lock().ok()?;
        let outputs = session.run(ort::inputs![tensor]).ok()?;
        let (_, val) = outputs.iter().next()?;
        let (_, data) = val.try_extract_tensor::<f32>().ok()?;
        if data.len() != NUM_FUTURES {
            return None;
        }
        let mut logits = [0.0f32; NUM_FUTURES];
        logits.copy_from_slice(&data[..NUM_FUTURES]);
        Some(logits)
    }

    /// Advance the 50 Hz VAP state machine by one 20 ms frame and compute 256-future marginals.
    pub fn step_20ms(&mut self, input: &VapStepInput) -> VapProjection {
        let (caller_speaking, agent_speaking) = self.advance_state(input);

        // Compute 256-future logits (ONNX if loaded, else calibrated 50 Hz causal projector)
        let mut logits = self.compute_256_logits(input, caller_speaking, agent_speaking);
        let mut used_onnx = false;

        #[cfg(feature = "napi")]
        if let Some((shared_session, flat)) = self.snapshot_onnx_input() {
            if let Some(onnx_logits) = Self::run_onnx_logits(&shared_session, flat) {
                logits = onnx_logits;
                self.cached_onnx_logits = Some(onnx_logits);
                self.onnx_cache_age_frames = 0;
                used_onnx = true;
            }
        }

        let probs = softmax_256(&logits);
        self.decode_marginals(&probs, caller_speaking, agent_speaking, used_onnx)
    }

    /// Construct calibrated 256-future log-potentials from dual-channel history + prosody.
    /// Bit layout of state `s` in `0..256`:
    /// - bits 0..3: caller active in future bins 0 (0-200ms), 1 (200-600ms), 2 (600-1200ms), 3 (1200-2000ms)
    /// - bits 4..7: agent  active in future bins 0..3
    fn compute_256_logits(
        &self,
        input: &VapStepInput,
        caller_speaking: bool,
        agent_speaking: bool,
    ) -> [f32; NUM_FUTURES] {
        // 1. Estimate per-bin marginal log-odds for caller continuing vs stopping
        let terminal_cue = (if input.terminal_f0_slope_hz_per_s <= -45.0 {
            1.4
        } else if input.terminal_f0_slope_hz_per_s >= 60.0 {
            1.1
        } else {
            -0.3
        }) + (if input.final_syllable_lengthening >= 1.30 {
            0.9
        } else {
            0.0
        }) + (if input.energy_trend_db_per_s <= -12.0 {
            0.8
        } else {
            0.0
        });

        let hold_cue = (if input.has_trailing_inhale { 2.6 } else { 0.0 })
            + (if input.head_gesture_thinking { 1.6 } else { 0.0 })
            + (if input.terminal_f0_slope_hz_per_s.abs() < 16.0 && caller_speaking {
                0.7
            } else {
                0.0
            });

        let turn_maturity = (self.caller_turn_ms / 1800.0).clamp(0.0, 1.5);
        let silence_push = (self.caller_silence_ms / 350.0).clamp(0.0, 2.2);

        // Caller bin log-odds [b0, b1, b2, b3]
        let caller_end_pressure =
            (terminal_cue + silence_push + turn_maturity * 0.6 - hold_cue).clamp(-3.5, 4.0);
        let c_lo: [f32; 4] = if caller_speaking || self.caller_turn_ms > 180.0 {
            [
                if caller_speaking {
                    1.2 - caller_end_pressure * 0.45
                } else {
                    -0.9 - caller_end_pressure * 0.55 + hold_cue * 0.7
                },
                -caller_end_pressure * 0.85 + hold_cue * 0.65,
                -caller_end_pressure * 1.05 + hold_cue * 0.55,
                -caller_end_pressure * 1.10 + hold_cue * 0.45,
            ]
        } else if agent_speaking {
            // Caller quiet while agent speaks (unless shaking head or starting overlap)
            let barge_bias = if input.head_gesture_shake { 1.4 } else { -1.6 };
            [barge_bias, barge_bias + 0.3, barge_bias + 0.5, barge_bias + 0.4]
        } else {
            [-0.4, -0.2, 0.0, 0.0]
        };

        // Agent bin log-odds [b0, b1, b2, b3]
        let a_lo: [f32; 4] = if agent_speaking {
            let yield_pressure = (self.overlap_ms / 240.0).clamp(0.0, 3.0)
                + if input.head_gesture_shake { 1.8 } else { 0.0 };
            [
                1.8 - yield_pressure,
                1.4 - yield_pressure * 1.3,
                0.9 - yield_pressure * 1.5,
                0.5 - yield_pressure * 1.5,
            ]
        } else if self.caller_turn_ms >= 2200.0
            && self.caller_silence_ms >= 80.0
            && self.caller_silence_ms <= 360.0
            && input.has_trailing_inhale
        {
            // Prime mid-monologue backchannel window: brief agent burst in bin 0/1, quiet in 2/3!
            [0.9, 0.4, -2.0, -2.2]
        } else {
            // Agent ready to take floor if caller is yielding
            let take_floor = (caller_end_pressure - 0.5).clamp(-2.5, 3.2);
            [take_floor * 0.35, take_floor * 0.95, take_floor * 1.15, take_floor * 1.10]
        };

        // Assemble 256 joint future logits with realistic human anti-overlap prior
        let mut logits = [0.0f32; NUM_FUTURES];
        for (state, slot) in logits.iter_mut().enumerate() {
            let mut score = 0.0f32;
            for b in 0..4 {
                let c_on = ((state >> b) & 1) == 1;
                let a_on = ((state >> (b + 4)) & 1) == 1;
                score += if c_on { c_lo[b] } else { -c_lo[b] * 0.5 };
                score += if a_on { a_lo[b] } else { -a_lo[b] * 0.5 };
                // Humans avoid prolonged simultaneous talking in bins 2-3
                if c_on && a_on && b >= 2 {
                    score -= 1.3;
                }
            }
            *slot = score;
        }
        logits
    }

    fn decode_marginals(
        &mut self,
        probs: &[f32; NUM_FUTURES],
        caller_speaking: bool,
        agent_speaking: bool,
        used_onnx: bool,
    ) -> VapProjection {
        let mut p_c_now = 0.0f32;
        let mut p_a_now = 0.0f32;
        let mut p_c_fut = 0.0f32;
        let mut p_a_fut = 0.0f32;
        let mut p_shift = 0.0f32;
        let mut p_hold = 0.0f32;
        let mut p_bc = 0.0f32;
        let mut p_interrupt = 0.0f32;
        let mut entropy = 0.0f32;

        for (state, &p) in probs.iter().enumerate() {
            if p > 1e-9 {
                entropy -= p * p.ln();
            }
            let c0 = (state & 1) != 0;
            let c1 = (state & 2) != 0;
            let c2 = (state & 4) != 0;
            let c3 = (state & 8) != 0;
            let a0 = (state & 16) != 0;
            let a1 = (state & 32) != 0;
            let a2 = (state & 64) != 0;
            let a3 = (state & 128) != 0;

            let c_now = c0 || c1;
            let a_now = a0 || a1;
            let c_fut = c2 || c3;
            let a_fut = a2 || a3;

            if c_now {
                p_c_now += p;
            }
            if a_now {
                p_a_now += p;
            }
            if c_fut {
                p_c_fut += p;
            }
            if a_fut {
                p_a_fut += p;
            }

            // Turn shift (caller -> agent): agent speaks in future bins while caller stops
            if a_fut && !c_fut {
                p_shift += p;
            }
            // Caller hold: caller active across near & far bins while agent stays silent
            if (c1 || c2) && c3 && !a_fut {
                p_hold += p;
            }
            // Backchannel: brief agent activity in bin 0 or 1 while caller continues in bins 2-3 and agent quiet in 2-3
            if (a0 || a1) && !a2 && !a3 && c_fut {
                p_bc += p;
            }
            // Interruption: while agent speaking, caller active in near/far and agent yields in far
            if agent_speaking && c_now && c_fut && !a3 {
                p_interrupt += p;
            }
        }

        let p_now_caller = p_c_now / (p_c_now + p_a_now + 1e-6);
        let p_future_caller = p_c_fut / (p_c_fut + p_a_fut + 1e-6);

        // Speculative trigger: caller has spoken meaningfully and VAP forecasts imminent handover
        let speculative_trigger = !agent_speaking
            && self.caller_turn_ms >= 300.0
            && p_shift >= self.speculative_threshold;

        // Backchannel trigger: long caller turn, crisp backchannel window, outside cooldown
        let backchannel_trigger = !agent_speaking
            && self.caller_turn_ms >= 2_000.0
            && self.last_bc_cooldown_ms <= 0.0
            && p_bc >= self.backchannel_threshold
            && !caller_speaking;
        if backchannel_trigger {
            self.last_bc_cooldown_ms = 4_000.0;
        }

        VapProjection {
            p_now_caller: p_now_caller.clamp(0.0, 1.0),
            p_future_caller: p_future_caller.clamp(0.0, 1.0),
            p_shift: p_shift.clamp(0.0, 1.0),
            p_hold: p_hold.clamp(0.0, 1.0),
            p_backchannel: p_bc.clamp(0.0, 1.0),
            p_interrupt: p_interrupt.clamp(0.0, 1.0),
            speculative_trigger,
            backchannel_trigger,
            entropy,
            using_onnx: used_onnx || self.using_onnx,
        }
    }
}

fn softmax_256(logits: &[f32; NUM_FUTURES]) -> [f32; NUM_FUTURES] {
    let max_v = logits.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let mut out = [0.0f32; NUM_FUTURES];
    let mut sum = 0.0f32;
    for i in 0..NUM_FUTURES {
        let e = (logits[i] - max_v).exp();
        out[i] = e;
        sum += e;
    }
    let inv = 1.0 / sum.max(1e-12);
    for v in &mut out {
        *v *= inv;
    }
    out
}

// ============================================================================
// NAPI BINDINGS
// ============================================================================

#[cfg(feature = "napi")]
#[napi(object)]
pub struct NativeVapStepInput {
    pub caller_activity: f64,
    pub agent_activity: f64,
    pub terminal_f0_slope_hz_per_s: f64,
    pub energy_trend_db_per_s: f64,
    pub final_syllable_lengthening: f64,
    pub has_trailing_inhale: bool,
    pub head_gesture_thinking: Option<bool>,
    pub head_gesture_shake: Option<bool>,
}

#[cfg(feature = "napi")]
#[napi(object)]
pub struct NativeVapProjection {
    pub p_now_caller: f64,
    pub p_future_caller: f64,
    pub p_shift: f64,
    pub p_hold: f64,
    pub p_backchannel: f64,
    pub p_interrupt: f64,
    pub speculative_trigger: bool,
    pub backchannel_trigger: bool,
    pub entropy: f64,
    pub using_onnx: bool,
}

#[cfg(feature = "napi")]
#[napi]
pub struct NativeVapEngine {
    inner: Arc<Mutex<VapEngine>>,
}

#[cfg(feature = "napi")]
pub struct VapOnnxRefreshTask {
    inner: Arc<Mutex<VapEngine>>,
}

#[cfg(feature = "napi")]
#[napi]
impl Task for VapOnnxRefreshTask {
    type Output = bool;
    type JsValue = bool;

    fn compute(&mut self) -> Result<Self::Output> {
        let snapshot = self
            .inner
            .lock()
            .ok()
            .and_then(|g| g.snapshot_onnx_input());
        let Some((shared_session, flat)) = snapshot else {
            return Ok(false);
        };
        let Some(logits) = VapEngine::run_onnx_logits(&shared_session, flat) else {
            return Ok(false);
        };
        if let Ok(mut g) = self.inner.lock() {
            g.cached_onnx_logits = Some(logits);
            g.onnx_cache_age_frames = 0;
            return Ok(true);
        }
        Ok(false)
    }

    fn resolve(&mut self, _env: Env, ok: Self::Output) -> Result<Self::JsValue> {
        Ok(ok)
    }
}

#[cfg(feature = "napi")]
fn to_rust_vap_input(input: NativeVapStepInput) -> VapStepInput {
    VapStepInput {
        caller_activity: input.caller_activity as f32,
        agent_activity: input.agent_activity as f32,
        terminal_f0_slope_hz_per_s: input.terminal_f0_slope_hz_per_s as f32,
        energy_trend_db_per_s: input.energy_trend_db_per_s as f32,
        final_syllable_lengthening: input.final_syllable_lengthening as f32,
        has_trailing_inhale: input.has_trailing_inhale,
        head_gesture_thinking: input.head_gesture_thinking.unwrap_or(false),
        head_gesture_shake: input.head_gesture_shake.unwrap_or(false),
    }
}

#[cfg(feature = "napi")]
fn to_native_vap_projection(p: VapProjection) -> NativeVapProjection {
    NativeVapProjection {
        p_now_caller: p.p_now_caller as f64,
        p_future_caller: p.p_future_caller as f64,
        p_shift: p.p_shift as f64,
        p_hold: p.p_hold as f64,
        p_backchannel: p.p_backchannel as f64,
        p_interrupt: p.p_interrupt as f64,
        speculative_trigger: p.speculative_trigger,
        backchannel_trigger: p.backchannel_trigger,
        entropy: p.entropy as f64,
        using_onnx: p.using_onnx,
    }
}

#[cfg(feature = "napi")]
#[napi]
impl NativeVapEngine {
    #[napi(constructor)]
    pub fn new(
        speculative_threshold: Option<f64>,
        backchannel_threshold: Option<f64>,
        onnx_model_path: Option<String>,
    ) -> Self {
        Self {
            inner: Arc::new(Mutex::new(VapEngine::new(
                speculative_threshold.unwrap_or(0.60) as f32,
                backchannel_threshold.unwrap_or(0.38) as f32,
                onnx_model_path.as_deref(),
            ))),
        }
    }

    #[napi]
    pub fn step_20ms(&mut self, input: NativeVapStepInput) -> NativeVapProjection {
        let rust_in = to_rust_vap_input(input);
        let p = self
            .inner
            .lock()
            .map(|mut g| g.step_20ms(&rust_in))
            .unwrap_or(VapProjection {
                p_now_caller: 0.5,
                p_future_caller: 0.5,
                p_shift: 0.0,
                p_hold: 0.5,
                p_backchannel: 0.0,
                p_interrupt: 0.0,
                speculative_trigger: false,
                backchannel_trigger: false,
                entropy: 5.54,
                using_onnx: false,
            });
        to_native_vap_projection(p)
    }

    /// Non-blocking 50 Hz step (~0.02 ms) using cached async ONNX logits (never runs ONNX on main loop).
    #[napi]
    pub fn step_20ms_fast(&mut self, input: NativeVapStepInput) -> NativeVapProjection {
        let rust_in = to_rust_vap_input(input);
        let p = self
            .inner
            .lock()
            .map(|mut g| g.step_20ms_nonblocking(&rust_in))
            .unwrap_or(VapProjection {
                p_now_caller: 0.5,
                p_future_caller: 0.5,
                p_shift: 0.0,
                p_hold: 0.5,
                p_backchannel: 0.0,
                p_interrupt: 0.0,
                speculative_trigger: false,
                backchannel_trigger: false,
                entropy: 5.54,
                using_onnx: false,
            });
        to_native_vap_projection(p)
    }

    /// Refresh 256-future ONNX logits on the libuv worker pool (0 ms main-loop stall).
    #[napi]
    pub fn refresh_onnx_async(&self) -> AsyncTask<VapOnnxRefreshTask> {
        AsyncTask::new(VapOnnxRefreshTask {
            inner: Arc::clone(&self.inner),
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

    #[test]
    fn forecasts_turn_shift_and_speculative_trigger_before_silence() {
        let mut vap = VapEngine::new(0.58, 0.35, None);
        // Caller speaks for 1.0 s with falling final pitch + lengthening + energy decay
        let mut proj = None;
        for step in 0..50 {
            let ending = step >= 38;
            proj = Some(vap.step_20ms(&VapStepInput {
                caller_activity: 0.85,
                agent_activity: 0.0,
                terminal_f0_slope_hz_per_s: if ending { -95.0 } else { -5.0 },
                energy_trend_db_per_s: if ending { -18.0 } else { 0.0 },
                final_syllable_lengthening: if ending { 1.45 } else { 1.0 },
                has_trailing_inhale: false,
                head_gesture_thinking: false,
                head_gesture_shake: false,
            }));
        }
        let p = proj.unwrap();
        assert!(
            p.p_shift >= 0.58 && p.speculative_trigger,
            "Expected speculative turn-shift BEFORE silence, got p_shift={:.3}",
            p.p_shift
        );
    }

    #[test]
    fn suppresses_shift_and_holds_on_trailing_inhale_or_head_tilt() {
        let mut vap = VapEngine::new(0.58, 0.35, None);
        for _ in 0..40 {
            vap.step_20ms(&VapStepInput {
                caller_activity: 0.8,
                agent_activity: 0.0,
                terminal_f0_slope_hz_per_s: -10.0,
                ..Default::default()
            });
        }
        // Brief pause with sharp inhale + thinking head tilt -> must HOLD, never trigger shift!
        let p = vap.step_20ms(&VapStepInput {
            caller_activity: 0.05,
            agent_activity: 0.0,
            terminal_f0_slope_hz_per_s: -10.0,
            has_trailing_inhale: true,
            head_gesture_thinking: true,
            ..Default::default()
        });
        assert!(!p.speculative_trigger, "Inhale + thinking tilt must block speculative shift");
        assert!(p.p_hold > p.p_shift, "Expected p_hold ({:.3}) > p_shift ({:.3})", p.p_hold, p.p_shift);
    }

    #[test]
    fn detects_backchannel_slot_during_long_caller_monologue() {
        let mut vap = VapEngine::new(0.58, 0.35, None);
        // 2.6 seconds of caller monologue
        for _ in 0..130 {
            vap.step_20ms(&VapStepInput {
                caller_activity: 0.85,
                agent_activity: 0.0,
                ..Default::default()
            });
        }
        // 160 ms phrase-boundary breath dip with inhale (caller clearly continuing)
        let mut bc_fired = false;
        for _ in 0..8 {
            let p = vap.step_20ms(&VapStepInput {
                caller_activity: 0.05,
                agent_activity: 0.0,
                has_trailing_inhale: true,
                ..Default::default()
            });
            if p.backchannel_trigger {
                bc_fired = true;
            }
        }
        assert!(bc_fired, "Expected crisp VAP backchannel window during long monologue breath dip");
    }

    #[test]
    fn raises_interrupt_prob_when_caller_shakes_head_or_overlaps_agent() {
        let mut vap = VapEngine::new(0.58, 0.35, None);
        let mut last = None;
        for _ in 0..20 {
            last = Some(vap.step_20ms(&VapStepInput {
                caller_activity: 0.85,
                agent_activity: 0.85,
                head_gesture_shake: true,
                ..Default::default()
            }));
        }
        let p = last.unwrap();
        assert!(p.p_interrupt > 0.45, "Expected elevated p_interrupt on overlap + head shake, got {:.3}", p.p_interrupt);
    }
}
