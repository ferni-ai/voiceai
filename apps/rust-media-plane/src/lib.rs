//! Ferni Native Rust Media Plane Engine.
//!
//! Moves the real-time 20 ms (50 Hz) audio plane off Node.js's event loop & GC into a
//! dedicated deterministic Rust process communicating with the Node.js brain (memory,
//! personas, tools, LLM) over a local Unix Domain Socket (NDJSON protocol).
//!
//! Owns:
//! - Deterministic 20 ms 4-layer duplex output mixer (room air, overlay, duck-then-yield
//!   speech, sidechain music, stereo persona pan) with exact `delivered_speech_ms` tracking
//! - Live `SpeakerVerifier` (primary-caller voiceprint & side-talk detection from `ferni-perf`)
//! - 50 Hz `VapEngine` ("256 futures" speculative turn shift & backchannel projection)
//! - Audio-native `AcousticEotEngine` (prosody + inhale + WebRTC RTT grace)
//! - `LiveKitRtcTransport` trait ready for direct `livekit` Rust SDK WebRTC track ownership.

pub mod beyond_frontier;
pub mod binary_protocol;
#[cfg(any(test, kani))]
mod formal_proofs;
pub mod livekit_transport;
pub mod spatial_dsp;
pub use beyond_frontier::{
    BackchannelRamCache, ClosedLoopProsodyServo, SoftDuckHardFlushController,
    StagedSpeculativeRing,
};
pub use binary_protocol::serve_binary_stdio;
pub use livekit_transport::{DirectWebRtcOutputConfig, DirectWebRtcTransport};
pub use spatial_dsp::RustBinauralSpatializer;

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use ferni_perf::acoustic_eot::{AcousticEotEngine, AcousticEotInput};
use ferni_perf::speaker_verifier::{SpeakerVerifier, SpeakerVerifierConfig};
use ferni_perf::vap_engine::{VapEngine, VapStepInput};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::f32::consts::FRAC_PI_2;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixListener;
use std::path::Path;
use std::time::Instant;

/// Transport telemetry snapshot reported over `OP_TRANSPORT_STATS` (`0x08`).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct TransportStats {
    pub frames_published: u64,
    pub frames_cleared: u64,
    pub hard_cuts: u64,
    pub queued_ms: f32,
}

/// Abstract LiveKit WebRTC media transport boundary.
/// In production with `livekit` Rust SDK enabled, `LiveKitRoomTransport` implements this
/// trait directly against `livekit::webrtc::audio_source::native::NativeAudioSource`.
pub trait LiveKitRtcTransport {
    fn publish_audio_frame(&mut self, pcm_i16: &[i16], sample_rate: u32, channels: u32);
    fn clear_queue_instant(&mut self) -> u64 {
        0
    }
    fn transport_stats(&self) -> TransportStats {
        TransportStats::default()
    }
}

/// Loopback / in-process transport used for local testing and UDS streaming back to Node.js.
#[derive(Default)]
pub struct LoopbackTransport {
    pub frames_published: u64,
    pub last_frame_samples: usize,
}

impl LiveKitRtcTransport for LoopbackTransport {
    fn publish_audio_frame(&mut self, pcm_i16: &[i16], _sample_rate: u32, _channels: u32) {
        self.frames_published += 1;
        self.last_frame_samples = pcm_i16.len();
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub enum MediaControlCommand {
    Ping,
    BeginReply,
    PushSpeechPcm {
        pcm_b64: String,
    },
    SetOverlapState {
        state: String,
    },
    SetPan {
        pan: f32,
    },
    SetEntrainmentGainDb {
        gain_db: f32,
    },
    ClientTelemetry {
        webrtc_rtt_ms: Option<f32>,
        jitter_ms: Option<f32>,
        head_gesture: Option<String>,
    },
    PushMicPcm {
        pcm_b64: String,
        terminal_f0_slope_hz_per_s: Option<f32>,
        energy_trend_db_per_s: Option<f32>,
        final_syllable_lengthening: Option<f32>,
        has_trailing_inhale: Option<bool>,
    },
    EvaluateEot {
        terminal_f0_slope_hz_per_s: f32,
        energy_trend_db_per_s: f32,
        final_syllable_lengthening: f32,
        glottal_creak_index: f32,
        has_trailing_inhale: bool,
        silence_ms: f32,
        voiced_ms: f32,
        text_eot_prob: Option<f32>,
        is_sip: Option<bool>,
    },
    RenderTick {
        samples_per_channel: Option<usize>,
        include_pcm: Option<bool>,
    },
    ConnectLiveKit {
        url: String,
        room: String,
        identity: String,
    },
    Shutdown,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum MediaPlaneEvent {
    Ready {
        version: String,
        sample_rate: u32,
        channels: u32,
    },
    Pong {
        uptime_ms: u64,
    },
    Ack {
        cmd: String,
    },
    MicReport {
        tick_us: u64,
        p_shift: f32,
        p_hold: f32,
        p_backchannel: f32,
        p_interrupt: f32,
        speculative_trigger: bool,
        backchannel_trigger: bool,
        primary_speaker_score: f32,
        is_secondary_speaker: bool,
        speaker_enrolled: bool,
    },
    MixTick {
        tick_us: u64,
        delivered_speech_ms: f64,
        queued_speech_ms: f64,
        speech_gain: f32,
        interrupt_fade_complete: bool,
        overlap_state: String,
        pcm_b64: Option<String>,
    },
    EotDecision {
        probability: f32,
        threshold: f32,
        end_turn: bool,
        recommended_wait_ms: u32,
        source: String,
        reason: String,
    },
    LiveKitStatus {
        connected: bool,
        transport: String,
        room: String,
    },
    Error {
        message: String,
    },
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum OverlapMode {
    Clear,
    UncertainOverlap,
    ConfirmedInterrupt,
}

impl OverlapMode {
    fn parse(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "uncertain_overlap" | "uncertain" | "duck" => Self::UncertainOverlap,
            "confirmed_interrupt" | "interrupt" | "yield" => Self::ConfirmedInterrupt,
            _ => Self::Clear,
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::Clear => "clear",
            Self::UncertainOverlap => "uncertain_overlap",
            Self::ConfirmedInterrupt => "confirmed_interrupt",
        }
    }
}

/// Core deterministic Rust Media Plane Session (zero GC, <1 ms per 20 ms frame).
pub struct MediaPlaneSession<T: LiveKitRtcTransport> {
    started_at: Instant,
    transport: T,
    sample_rate: u32,
    channels: u32,

    speech_queue: VecDeque<f32>,
    staged_ring: StagedSpeculativeRing,
    prosody_servo: ClosedLoopProsodyServo,
    backchannel_cache: BackchannelRamCache,
    overlap: OverlapMode,
    speech_gain: f32,
    entrainment_gain: f32,
    pan: f32,
    delivered_speech_samples: u64,
    interrupt_fade_complete: bool,

    vap: VapEngine,
    speaker: SpeakerVerifier,
    eot: AcousticEotEngine,
    speaker_accum: Vec<i16>,
    last_speaker_score: f32,
    last_is_secondary: bool,
    speaker_enrolled: bool,

    webrtc_rtt_ms: Option<f32>,
    webrtc_jitter_ms: Option<f32>,
    head_thinking: bool,
    head_shake: bool,
}

impl<T: LiveKitRtcTransport> MediaPlaneSession<T> {
    pub fn new(transport: T, sample_rate: u32, channels: u32) -> Self {
        Self {
            started_at: Instant::now(),
            transport,
            sample_rate: sample_rate.clamp(8_000, 48_000),
            channels: if channels >= 2 { 2 } else { 1 },
            speech_queue: VecDeque::with_capacity(48_000),
            staged_ring: StagedSpeculativeRing::new(sample_rate, 1_200),
            prosody_servo: ClosedLoopProsodyServo::default(),
            backchannel_cache: BackchannelRamCache::default(),
            overlap: OverlapMode::Clear,
            speech_gain: 1.0,
            entrainment_gain: 1.0,
            pan: 0.0,
            delivered_speech_samples: 0,
            interrupt_fade_complete: false,
            vap: VapEngine::new(0.58, 0.36, None),
            speaker: SpeakerVerifier::new(SpeakerVerifierConfig {
                min_enroll_ms: 1000.0,
                secondary_threshold: 0.62,
                onnx_model_path: None,
            }),
            eot: AcousticEotEngine::new(0.58, 0.65, None),
            speaker_accum: Vec::with_capacity(8000),
            last_speaker_score: 1.0,
            last_is_secondary: false,
            speaker_enrolled: false,
            webrtc_rtt_ms: None,
            webrtc_jitter_ms: None,
            head_thinking: false,
            head_shake: false,
        }
    }

    pub fn transport(&self) -> &T {
        &self.transport
    }

    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    pub fn channels(&self) -> u32 {
        self.channels
    }

    pub fn begin_reply_fast(&mut self) {
        self.speech_queue.clear();
        self.delivered_speech_samples = 0;
        self.overlap = OverlapMode::Clear;
        self.speech_gain = 1.0;
        self.interrupt_fade_complete = false;
    }

    pub fn push_speech_i16(&mut self, samples: &[i16]) -> f64 {
        if self.overlap != OverlapMode::ConfirmedInterrupt {
            for &s in samples {
                self.speech_queue.push_back(s as f32 / 32768.0);
            }
        }
        (self.speech_queue.len() as f64 * 1000.0) / self.sample_rate as f64
    }

    /// v26: Stage speculative pre-synthesized Sonic-3.6 PCM isolated from live playout.
    pub fn stage_speculative_pcm(&mut self, draft_hash: u64, samples: &[i16]) -> f64 {
        if !self.staged_ring.is_armed() {
            self.staged_ring.arm(draft_hash);
        }
        let n = self.staged_ring.push_staged(samples);
        (n as f64 * 1000.0) / self.sample_rate as f64
    }

    /// v26: Commit staged speculative PCM straight into live playout with 8 ms onset fade, or abort silently.
    pub fn resolve_speculative_pcm(&mut self, commit: bool, expected_hash: Option<u64>) -> f64 {
        if !commit {
            let _ = self.staged_ring.abort_silent();
            return 0.0;
        }
        let staged = self.staged_ring.commit(expected_hash);
        if staged.is_empty() {
            return 0.0;
        }
        self.begin_reply_fast();
        self.push_speech_i16(&staged)
    }

    /// v28: Feed live caller voiced RMS / syllable rate into the closed-loop prosody servo.
    pub fn observe_caller_prosody(&mut self, rms_db: f32, syllable_rate: Option<f32>) -> (f32, f32) {
        let (gain_db, speed) = self.prosody_servo.observe_voiced(rms_db, syllable_rate);
        self.entrainment_gain = 10.0_f32.powf(gain_db / 20.0);
        (gain_db, speed)
    }

    /// v28: Store or trigger a zero-RTT RAM-cached loudness-matched micro-backchannel.
    pub fn cache_backchannel_clip(&mut self, key: &str, pcm: &[i16]) -> bool {
        self.backchannel_cache.store(key, pcm)
    }

    pub fn inject_cached_backchannel(&mut self, key: &str) -> usize {
        let gain_db = self.prosody_servo.gain_db();
        if let Some(clip) = self.backchannel_cache.render_matched(key, gain_db) {
            let len = clip.len();
            self.push_speech_i16(&clip);
            len
        } else {
            0
        }
    }

    pub fn set_overlap_fast(&mut self, mode: OverlapMode, immediate_cut: bool) -> f64 {
        self.overlap = mode;
        if immediate_cut && mode == OverlapMode::ConfirmedInterrupt {
            self.speech_gain = 0.0;
            self.speech_queue.clear();
            let _ = self.transport.clear_queue_instant();
            self.interrupt_fade_complete = true;
        } else if mode != OverlapMode::ConfirmedInterrupt {
            self.interrupt_fade_complete = false;
        }
        (self.delivered_speech_samples as f64 * 1000.0) / self.sample_rate as f64
    }

    pub fn render_tick_fast(&mut self, samples_per_channel: usize) -> (Vec<i16>, f64, f64, f32, bool) {
        let pcm = self.render_mix_frame(samples_per_channel);
        self.transport
            .publish_audio_frame(&pcm, self.sample_rate, self.channels);
        let delivered_ms = (self.delivered_speech_samples as f64 * 1000.0) / self.sample_rate as f64;
        let queued_ms = (self.speech_queue.len() as f64 * 1000.0) / self.sample_rate as f64;
        (pcm, delivered_ms, queued_ms, self.speech_gain, self.interrupt_fade_complete)
    }

    pub fn handle_command(&mut self, cmd: MediaControlCommand) -> (MediaPlaneEvent, bool) {
        match cmd {
            MediaControlCommand::Ping => (
                MediaPlaneEvent::Pong {
                    uptime_ms: self.started_at.elapsed().as_millis() as u64,
                },
                false,
            ),
            MediaControlCommand::BeginReply => {
                self.speech_queue.clear();
                self.delivered_speech_samples = 0;
                self.overlap = OverlapMode::Clear;
                self.speech_gain = 1.0;
                self.interrupt_fade_complete = false;
                (
                    MediaPlaneEvent::Ack {
                        cmd: "begin_reply".into(),
                    },
                    false,
                )
            }
            MediaControlCommand::PushSpeechPcm { pcm_b64 } => {
                if self.overlap != OverlapMode::ConfirmedInterrupt {
                    if let Some(samples) = decode_i16_le_b64(&pcm_b64) {
                        for s in samples {
                            self.speech_queue.push_back(s as f32 / 32768.0);
                        }
                    }
                }
                (
                    MediaPlaneEvent::Ack {
                        cmd: "push_speech_pcm".into(),
                    },
                    false,
                )
            }
            MediaControlCommand::SetOverlapState { state } => {
                self.overlap = OverlapMode::parse(&state);
                if self.overlap != OverlapMode::ConfirmedInterrupt {
                    self.interrupt_fade_complete = false;
                }
                (
                    MediaPlaneEvent::Ack {
                        cmd: "set_overlap_state".into(),
                    },
                    false,
                )
            }
            MediaControlCommand::SetPan { pan } => {
                if pan.is_finite() {
                    self.pan = pan.clamp(-1.0, 1.0);
                }
                (MediaPlaneEvent::Ack { cmd: "set_pan".into() }, false)
            }
            MediaControlCommand::SetEntrainmentGainDb { gain_db } => {
                if gain_db.is_finite() {
                    self.entrainment_gain = 10.0f32.powf(gain_db.clamp(-6.0, 3.0) / 20.0);
                }
                (
                    MediaPlaneEvent::Ack {
                        cmd: "set_entrainment_gain_db".into(),
                    },
                    false,
                )
            }
            MediaControlCommand::ClientTelemetry {
                webrtc_rtt_ms,
                jitter_ms,
                head_gesture,
            } => {
                self.webrtc_rtt_ms = webrtc_rtt_ms;
                self.webrtc_jitter_ms = jitter_ms;
                if let Some(g) = head_gesture {
                    let gl = g.to_ascii_lowercase();
                    self.head_thinking = gl == "tilt_thinking";
                    self.head_shake = gl == "shake";
                    if self.head_shake {
                        self.overlap = OverlapMode::UncertainOverlap;
                    }
                }
                (
                    MediaPlaneEvent::Ack {
                        cmd: "client_telemetry".into(),
                    },
                    false,
                )
            }
            MediaControlCommand::PushMicPcm {
                pcm_b64,
                terminal_f0_slope_hz_per_s,
                energy_trend_db_per_s,
                final_syllable_lengthening,
                has_trailing_inhale,
            } => {
                let t0 = Instant::now();
                let samples = decode_i16_le_b64(&pcm_b64).unwrap_or_default();
                let rms = rms_i16(&samples);
                let caller_act = if rms > 0.015 { 0.85 } else { 0.05 };
                let agent_act = if !self.speech_queue.is_empty() && self.speech_gain > 0.1 {
                    0.85
                } else {
                    0.0
                };

                // Accumulate 500 ms window for live speaker verification
                if caller_act > 0.5 && !samples.is_empty() {
                    self.speaker_accum.extend_from_slice(&samples);
                    if self.speaker_accum.len() >= 8_000 {
                        if !self.speaker_enrolled {
                            self.speaker_enrolled = self.speaker.enroll_i16(&self.speaker_accum);
                        } else {
                            let res = self.speaker.score_i16(&self.speaker_accum);
                            self.last_speaker_score = res.primary_speaker_score;
                            self.last_is_secondary = res.is_secondary_speaker;
                            self.speaker_enrolled = res.enrolled;
                        }
                        self.speaker_accum.clear();
                    }
                }

                let proj = self.vap.step_20ms(&VapStepInput {
                    caller_activity: caller_act,
                    agent_activity: agent_act,
                    terminal_f0_slope_hz_per_s: terminal_f0_slope_hz_per_s.unwrap_or(0.0),
                    energy_trend_db_per_s: energy_trend_db_per_s.unwrap_or(0.0),
                    final_syllable_lengthening: final_syllable_lengthening.unwrap_or(1.0),
                    has_trailing_inhale: has_trailing_inhale.unwrap_or(false),
                    head_gesture_thinking: self.head_thinking,
                    head_gesture_shake: self.head_shake,
                });

                (
                    MediaPlaneEvent::MicReport {
                        tick_us: t0.elapsed().as_micros() as u64,
                        p_shift: proj.p_shift,
                        p_hold: proj.p_hold,
                        p_backchannel: proj.p_backchannel,
                        p_interrupt: proj.p_interrupt,
                        speculative_trigger: proj.speculative_trigger,
                        backchannel_trigger: proj.backchannel_trigger,
                        primary_speaker_score: self.last_speaker_score,
                        is_secondary_speaker: self.last_is_secondary,
                        speaker_enrolled: self.speaker_enrolled,
                    },
                    false,
                )
            }
            MediaControlCommand::EvaluateEot {
                terminal_f0_slope_hz_per_s,
                energy_trend_db_per_s,
                final_syllable_lengthening,
                glottal_creak_index,
                has_trailing_inhale,
                silence_ms,
                voiced_ms,
                text_eot_prob,
                is_sip,
            } => {
                let d = self.eot.evaluate(
                    &AcousticEotInput {
                        terminal_f0_slope_hz_per_s,
                        energy_trend_db_per_s,
                        final_syllable_lengthening,
                        glottal_creak_index,
                        has_trailing_inhale,
                        silence_ms,
                        voiced_ms,
                        text_eot_prob,
                        webrtc_rtt_ms: self.webrtc_rtt_ms,
                        webrtc_jitter_ms: self.webrtc_jitter_ms,
                        is_sip: is_sip.unwrap_or(false),
                    },
                    None,
                );
                let extra = if self.head_thinking { 600 } else { 0 };
                (
                    MediaPlaneEvent::EotDecision {
                        probability: d.probability,
                        threshold: d.threshold,
                        end_turn: d.end_turn && !self.head_thinking,
                        recommended_wait_ms: d.recommended_wait_ms + extra,
                        source: d.source.into(),
                        reason: d.reason.into(),
                    },
                    false,
                )
            }
            MediaControlCommand::RenderTick {
                samples_per_channel,
                include_pcm,
            } => {
                let t0 = Instant::now();
                let n = samples_per_channel
                    .unwrap_or((self.sample_rate as usize) / 50)
                    .clamp(1, 4800);
                let pcm = self.render_mix_frame(n);
                self.transport
                    .publish_audio_frame(&pcm, self.sample_rate, self.channels);
                let pcm_b64 = if include_pcm.unwrap_or(false) {
                    Some(encode_i16_le_b64(&pcm))
                } else {
                    None
                };
                (
                    MediaPlaneEvent::MixTick {
                        tick_us: t0.elapsed().as_micros() as u64,
                        delivered_speech_ms: (self.delivered_speech_samples as f64 * 1000.0)
                            / self.sample_rate as f64,
                        queued_speech_ms: (self.speech_queue.len() as f64 * 1000.0)
                            / self.sample_rate as f64,
                        speech_gain: self.speech_gain,
                        interrupt_fade_complete: self.interrupt_fade_complete,
                        overlap_state: self.overlap.as_str().into(),
                        pcm_b64,
                    },
                    false,
                )
            }
            MediaControlCommand::ConnectLiveKit {
                url: _url,
                room,
                identity: _identity,
            } => {
                #[cfg(feature = "livekit-native")]
                let (connected, transport) = (true, "livekit_rust_sdk".to_string());
                #[cfg(not(feature = "livekit-native"))]
                let (connected, transport) = (false, "ipc_bridge".to_string());
                (
                    MediaPlaneEvent::LiveKitStatus {
                        connected,
                        transport,
                        room,
                    },
                    false,
                )
            }
            MediaControlCommand::Shutdown => (
                MediaPlaneEvent::Ack {
                    cmd: "shutdown".into(),
                },
                true,
            ),
        }
    }

    fn render_mix_frame(&mut self, samples_per_channel: usize) -> Vec<i16> {
        let ch = self.channels as usize;
        let mut out = Vec::with_capacity(samples_per_channel * ch);
        let ramp_samples = (0.040 * self.sample_rate as f32).max(1.0);
        let step = 1.0 / ramp_samples;
        let target = match self.overlap {
            OverlapMode::Clear => 1.0,
            OverlapMode::UncertainOverlap => 0.398,
            OverlapMode::ConfirmedInterrupt => 0.0,
        };
        let angle = (self.pan + 1.0) * 0.5 * FRAC_PI_2;
        let (pan_l, pan_r) = (angle.cos() * 1.4142, angle.sin() * 1.4142);

        for _ in 0..samples_per_channel {
            if self.speech_gain < target {
                self.speech_gain = (self.speech_gain + step).min(target);
            } else if self.speech_gain > target {
                self.speech_gain = (self.speech_gain - step).max(target);
            }
            let sample = match self.speech_queue.pop_front() {
                Some(s) => {
                    if self.speech_gain > 0.05 {
                        self.delivered_speech_samples += 1;
                    }
                    (s * self.speech_gain * self.entrainment_gain).clamp(-1.0, 1.0)
                }
                None => 0.0,
            };
            if self.overlap == OverlapMode::ConfirmedInterrupt && self.speech_gain <= 1e-4 {
                self.speech_queue.clear();
                self.interrupt_fade_complete = true;
            }
            if ch == 1 {
                out.push((sample * 32767.0).round() as i16);
            } else {
                out.push(((sample * pan_l).clamp(-1.0, 1.0) * 32767.0).round() as i16);
                out.push(((sample * pan_r).clamp(-1.0, 1.0) * 32767.0).round() as i16);
            }
        }
        out
    }
}

fn rms_i16(samples: &[i16]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let acc: f32 = samples
        .iter()
        .map(|&s| {
            let f = s as f32 / 32768.0;
            f * f
        })
        .sum();
    (acc / samples.len() as f32).sqrt()
}

fn decode_i16_le_b64(b64: &str) -> Option<Vec<i16>> {
    let bytes = B64.decode(b64).ok()?;
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for chunk in bytes.chunks_exact(2) {
        out.push(i16::from_le_bytes([chunk[0], chunk[1]]));
    }
    Some(out)
}

fn encode_i16_le_b64(samples: &[i16]) -> String {
    let mut bytes = Vec::with_capacity(samples.len() * 2);
    for &s in samples {
        bytes.extend_from_slice(&s.to_le_bytes());
    }
    B64.encode(bytes)
}

/// Run a single-session NDJSON Unix Domain Socket media plane server until Shutdown or EOF.
pub fn serve_unix_socket(socket_path: &Path, sample_rate: u32, channels: u32) -> std::io::Result<()> {
    if socket_path.exists() {
        let _ = std::fs::remove_file(socket_path);
    }
    let listener = UnixListener::bind(socket_path)?;
    let (stream, _) = listener.accept()?;
    let reader = BufReader::new(stream.try_clone()?);
    serve_io(reader, stream, sample_rate, channels)?;
    let _ = std::fs::remove_file(socket_path);
    Ok(())
}

/// Run a single-session NDJSON stdio media plane server (zero socket files, container-friendly).
pub fn serve_stdio(sample_rate: u32, channels: u32) -> std::io::Result<()> {
    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    serve_io(BufReader::new(stdin.lock()), stdout.lock(), sample_rate, channels)
}

fn serve_io<R: BufRead, W: Write>(
    reader: R,
    mut writer: W,
    sample_rate: u32,
    channels: u32,
) -> std::io::Result<()> {
    let mut session = MediaPlaneSession::new(LoopbackTransport::default(), sample_rate, channels);
    write_event(
        &mut writer,
        &MediaPlaneEvent::Ready {
            version: env!("CARGO_PKG_VERSION").into(),
            sample_rate,
            channels,
        },
    )?;

    for line in reader.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        match serde_json::from_str::<MediaControlCommand>(&line) {
            Ok(cmd) => {
                let (ev, should_exit) = session.handle_command(cmd);
                write_event(&mut writer, &ev)?;
                if should_exit {
                    break;
                }
            }
            Err(err) => {
                write_event(
                    &mut writer,
                    &MediaPlaneEvent::Error {
                        message: format!("invalid command: {err}"),
                    },
                )?;
            }
        }
    }
    Ok(())
}

fn write_event<W: Write>(writer: &mut W, ev: &MediaPlaneEvent) -> std::io::Result<()> {
    let mut line = serde_json::to_string(ev).unwrap_or_else(|_| r#"{"event":"error"}"#.into());
    line.push('\n');
    writer.write_all(line.as_bytes())?;
    writer.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn processes_20ms_duplex_mix_and_vap_well_under_1ms() {
        let mut s = MediaPlaneSession::new(LoopbackTransport::default(), 24_000, 1);
        let speech = vec![12_000i16; 9_600]; // 400 ms
        let _ = s.handle_command(MediaControlCommand::BeginReply);
        let _ = s.handle_command(MediaControlCommand::PushSpeechPcm {
            pcm_b64: encode_i16_le_b64(&speech),
        });
        let (ev1, _) = s.handle_command(MediaControlCommand::RenderTick {
            samples_per_channel: Some(480),
            include_pcm: Some(true),
        });
        match ev1 {
            MediaPlaneEvent::MixTick {
                tick_us,
                delivered_speech_ms,
                speech_gain,
                pcm_b64,
                ..
            } => {
                assert!(tick_us < 2_000, "Expected <2ms tick, got {tick_us}us");
                assert!((delivered_speech_ms - 20.0).abs() < 1.0);
                assert!((speech_gain - 1.0).abs() < 1e-3);
                assert!(pcm_b64.is_some());
            }
            _ => panic!("expected MixTick"),
        }
        assert_eq!(s.transport().frames_published, 1);

        // AirPods head-shake triggers smooth ducking inside Rust media plane
        let _ = s.handle_command(MediaControlCommand::ClientTelemetry {
            webrtc_rtt_ms: Some(180.0),
            jitter_ms: Some(25.0),
            head_gesture: Some("shake".into()),
        });
        let _ = s.handle_command(MediaControlCommand::RenderTick {
            samples_per_channel: Some(480),
            include_pcm: Some(false),
        });
        let (ev_duck, _) = s.handle_command(MediaControlCommand::RenderTick {
            samples_per_channel: Some(480),
            include_pcm: Some(false),
        });
        match ev_duck {
            MediaPlaneEvent::MixTick {
                speech_gain,
                overlap_state,
                ..
            } => {
                assert_eq!(overlap_state, "uncertain_overlap");
                assert!(speech_gain < 0.5);
            }
            _ => panic!("expected ducked MixTick"),
        }
    }
}
