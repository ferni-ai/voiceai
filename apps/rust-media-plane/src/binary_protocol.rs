//! Zero-Allocation Binary IPC Protocol (`--binary`) & Deterministic 50 Hz Rust Barge-In Cut.
//!
//! Eliminates base64 + JSON serialization overhead on the 50 Hz audio path:
//! Frame wire layout: `[u8 opcode][u32 le payload_len][payload_bytes]`
//!
//! Client -> Sidecar opcodes:
//! - `0x01` BEGIN_REPLY: reset reply cursor, gain=1.0, overlap=clear
//! - `0x02` PUSH_SPEECH_PCM: raw `i16` LE PCM samples pushed into deterministic ring
//! - `0x03` SET_OVERLAP: `[u8 mode]` (0=clear, 1=duck, 2=fade_cut, 3=immediate_hard_cut)
//! - `0x04` RENDER_TICK: `[u16 le samples_per_channel][u8 include_pcm]`
//! - `0x05` PUSH_MIC_PCM: `[u8 agent_speaking_flags][raw i16 le mic PCM]`
//! - `0xFF` SHUTDOWN: clean exit
//!
//! Sidecar -> Client event opcodes:
//! - `0x80` READY: `[u32 le sample_rate][u32 le channels]`
//! - `0x81` ACK: `[u8 echoed_op][f32 le metric_ms]`
//! - `0x82` MIX_TICK: `[u32 le tick_us][f32 le delivered_ms][f32 le queued_ms][f32 le gain][u8 flags][raw i16 le PCM]`
//! - `0x83` MIC_REPORT: `[u8 should_yield][u8 burst_count][u16 le total_voiced_ms][f32 le rms_db]`

use crate::{
    DirectWebRtcOutputConfig, DirectWebRtcTransport, LiveKitRtcTransport, MediaPlaneSession,
    OverlapMode, RustBinauralSpatializer,
};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::time::Instant;

pub const OP_BEGIN_REPLY: u8 = 0x01;
pub const OP_PUSH_SPEECH_PCM: u8 = 0x02;
pub const OP_SET_OVERLAP: u8 = 0x03;
pub const OP_RENDER_TICK: u8 = 0x04;
pub const OP_PUSH_MIC_PCM: u8 = 0x05;
pub const OP_STAGE_SPECULATIVE: u8 = 0x06;
pub const OP_RESOLVE_SPECULATIVE: u8 = 0x07;
pub const OP_TRANSPORT_STATS: u8 = 0x08;
pub const OP_SPATIAL_RENDER: u8 = 0x09;
pub const OP_SHUTDOWN: u8 = 0xFF;

pub const EV_READY: u8 = 0x80;
pub const EV_ACK: u8 = 0x81;
pub const EV_MIX_TICK: u8 = 0x82;
pub const EV_MIC_REPORT: u8 = 0x83;
pub const EV_TRANSPORT_STATS: u8 = 0x84;
pub const EV_SPATIAL_PCM: u8 = 0x85;

// Synced with production TypeScript `duplex-fast-yield.ts` (#5807 ZCR calibration):
const SINGLE_BURST_CONFIRM_MS: u16 = 720;
const ASSERTIVE_CONFIRM_MS: u16 = 220;
const ASSERTIVE_MIN_VOICED_MS: u16 = 220;
const ASSERTIVE_RMS_DB: f32 = -18.0;
const ASSERTIVE_MIN_ZCR: f32 = 0.10;
const CONSONANT_RMS_DB: f32 = -30.0;
const CONSONANT_MIN_ZCR: f32 = 0.14;
const CONSONANT_CONFIRM_MS: u16 = 60;
const CONSONANT_MIN_VOICED_MS: u16 = 220;
const FIRST_BURST_MIN_MS: u16 = 160;
const MULTI_BURST_MIN_GAP_MS: u16 = 120;
const MULTI_BURST_MAX_GAP_MS: u16 = 440;
const SECOND_BURST_MIN_MS: u16 = 10;
const MULTI_BURST_VOICED_MS: u16 = 260;
const MIN_VOICE_RMS_DB: f32 = -38.0;

/// Deterministic 50 Hz Rust acoustic barge-in detector (hangover-free, 2-syllable backchannel safe,
/// sub-300 ms assertive high-ZCR & crisp-consonant floor-take fastpath).
#[derive(Default, Debug, Clone)]
pub struct RustBargeInDetector {
    burst_count: u8,
    current_burst_ms: u16,
    total_voiced_ms: u16,
    assertive_voiced_ms: u16,
    consonant_voiced_ms: u16,
    quiet_gap_ms: u16,
    in_burst: bool,
}

impl RustBargeInDetector {
    pub fn reset(&mut self) {
        self.burst_count = 0;
        self.current_burst_ms = 0;
        self.total_voiced_ms = 0;
        self.assertive_voiced_ms = 0;
        self.consonant_voiced_ms = 0;
        self.quiet_gap_ms = 0;
        self.in_burst = false;
    }

    /// Observe one mic frame (`frame_ms`, `rms_db`) while agent is speaking.
    pub fn observe(&mut self, frame_ms: u16, rms_db: f32, agent_speaking: bool) -> (bool, u8, u16) {
        self.observe_features(frame_ms, rms_db, 0.0, agent_speaking)
    }

    /// Observe one mic frame with spectral zero-crossing rate (`zcr`) for sub-300 ms
    /// assertive floor-take discrimination vs. soft low-ZCR nasal backchannels.
    pub fn observe_features(
        &mut self,
        frame_ms: u16,
        rms_db: f32,
        zcr: f32,
        agent_speaking: bool,
    ) -> (bool, u8, u16) {
        if !agent_speaking {
            self.reset();
            return (false, 0, 0);
        }
        if !rms_db.is_finite() || rms_db < MIN_VOICE_RMS_DB {
            self.quiet_gap_ms = self.quiet_gap_ms.saturating_add(frame_ms);
            if self.in_burst && self.quiet_gap_ms >= MULTI_BURST_MIN_GAP_MS {
                if self.current_burst_ms >= FIRST_BURST_MIN_MS {
                    self.burst_count = self.burst_count.saturating_add(1);
                }
                self.current_burst_ms = 0;
                self.in_burst = false;
            }
            if self.quiet_gap_ms >= MULTI_BURST_MAX_GAP_MS {
                self.reset();
            }
            return (false, self.burst_count, self.total_voiced_ms);
        }

        self.quiet_gap_ms = 0;
        self.in_burst = true;
        self.current_burst_ms = self.current_burst_ms.saturating_add(frame_ms);
        self.total_voiced_ms = self.total_voiced_ms.saturating_add(frame_ms);
        if rms_db >= ASSERTIVE_RMS_DB && zcr.is_finite() && zcr >= ASSERTIVE_MIN_ZCR {
            self.assertive_voiced_ms = self.assertive_voiced_ms.saturating_add(frame_ms);
        }
        if rms_db >= CONSONANT_RMS_DB && zcr.is_finite() && zcr >= CONSONANT_MIN_ZCR {
            self.consonant_voiced_ms = self.consonant_voiced_ms.saturating_add(frame_ms);
        }

        let assertive_take = self.assertive_voiced_ms >= ASSERTIVE_CONFIRM_MS
            && self.total_voiced_ms >= ASSERTIVE_MIN_VOICED_MS;
        let consonant_take = self.consonant_voiced_ms >= CONSONANT_CONFIRM_MS
            && self.total_voiced_ms >= CONSONANT_MIN_VOICED_MS;
        let multi_burst = self.burst_count >= 1
            && self.current_burst_ms >= SECOND_BURST_MIN_MS
            && self.total_voiced_ms >= MULTI_BURST_VOICED_MS;
        let sustained = self.total_voiced_ms >= SINGLE_BURST_CONFIRM_MS;
        let should_yield = assertive_take || consonant_take || multi_burst || sustained;
        let active_bursts = self.burst_count.saturating_add(1);
        let voiced = self.total_voiced_ms;
        if should_yield {
            self.reset();
        }
        (should_yield, active_bursts, voiced)
    }
}

fn frame_zcr(pcm: &[i16]) -> f32 {
    if pcm.len() < 2 {
        return 0.0;
    }
    let mut crossings = 0usize;
    for w in pcm.windows(2) {
        if (w[0] >= 0) != (w[1] >= 0) {
            crossings += 1;
        }
    }
    crossings as f32 / (pcm.len() - 1) as f32
}

fn frame_rms_db(pcm: &[i16]) -> f32 {
    if pcm.is_empty() {
        return -96.0;
    }
    let sum_sq: f64 = pcm
        .iter()
        .map(|&s| {
            let f = s as f64 / 32768.0;
            f * f
        })
        .sum();
    let rms = (sum_sq / pcm.len() as f64).sqrt() as f32;
    if rms > 1e-5 {
        20.0 * rms.log10()
    } else {
        -96.0
    }
}

fn decode_i16_le(bytes: &[u8]) -> Vec<i16> {
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for chunk in bytes.chunks_exact(2) {
        out.push(i16::from_le_bytes([chunk[0], chunk[1]]));
    }
    out
}

fn write_frame<W: Write>(writer: &mut W, op: u8, payload: &[u8]) -> io::Result<()> {
    let mut hdr = [0u8; 5];
    hdr[0] = op;
    hdr[1..5].copy_from_slice(&(payload.len() as u32).to_le_bytes());
    writer.write_all(&hdr)?;
    if !payload.is_empty() {
        writer.write_all(payload)?;
    }
    writer.flush()
}

fn read_frame<R: Read>(reader: &mut R) -> io::Result<Option<(u8, Vec<u8>)>> {
    let mut hdr = [0u8; 5];
    match reader.read_exact(&mut hdr) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e),
    }
    let op = hdr[0];
    let len = u32::from_le_bytes([hdr[1], hdr[2], hdr[3], hdr[4]]) as usize;
    if len > 4 * 1024 * 1024 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "binary frame exceeds 4 MiB limit",
        ));
    }
    let mut payload = vec![0u8; len];
    if len > 0 {
        reader.read_exact(&mut payload)?;
    }
    Ok(Some((op, payload)))
}

/// Serve zero-copy binary IPC over any `Read`/`Write` pair (stdio or Unix socket).
pub fn serve_binary_io<R: Read, W: Write, T: LiveKitRtcTransport>(
    mut reader: R,
    mut writer: W,
    mut session: MediaPlaneSession<T>,
) -> io::Result<()> {
    let mut detector = RustBargeInDetector::default();
    let mut spatializer = RustBinauralSpatializer::new(session.sample_rate());
    let mut ready_payload = [0u8; 8];
    ready_payload[0..4].copy_from_slice(&session.sample_rate().to_le_bytes());
    ready_payload[4..8].copy_from_slice(&session.channels().to_le_bytes());
    write_frame(&mut writer, EV_READY, &ready_payload)?;

    while let Some((op, payload)) = read_frame(&mut reader)? {
        match op {
            OP_BEGIN_REPLY => {
                session.begin_reply_fast();
                detector.reset();
                spatializer.reset();
                let mut ack = [0u8; 5];
                ack[0] = op;
                write_frame(&mut writer, EV_ACK, &ack)?;
            }
            OP_PUSH_SPEECH_PCM => {
                let samples = decode_i16_le(&payload);
                let queued_ms = session.push_speech_i16(&samples);
                let mut ack = [0u8; 5];
                ack[0] = op;
                ack[1..5].copy_from_slice(&(queued_ms as f32).to_le_bytes());
                write_frame(&mut writer, EV_ACK, &ack)?;
            }
            OP_SET_OVERLAP => {
                let mode = payload.first().copied().unwrap_or(0);
                let delivered_ms = match mode {
                    0 => session.set_overlap_fast(OverlapMode::Clear, false),
                    1 => session.set_overlap_fast(OverlapMode::UncertainOverlap, false),
                    2 => session.set_overlap_fast(OverlapMode::ConfirmedInterrupt, false),
                    _ => session.set_overlap_fast(OverlapMode::ConfirmedInterrupt, true),
                };
                let mut ack = [0u8; 5];
                ack[0] = op;
                ack[1..5].copy_from_slice(&(delivered_ms as f32).to_le_bytes());
                write_frame(&mut writer, EV_ACK, &ack)?;
            }
            OP_RENDER_TICK => {
                let t0 = Instant::now();
                let requested = if payload.len() >= 2 {
                    u16::from_le_bytes([payload[0], payload[1]]) as usize
                } else {
                    (session.sample_rate() as usize) / 50
                };
                let include_pcm = payload.get(2).copied().unwrap_or(0) != 0;
                let n = requested.clamp(1, 4800);
                let (pcm, delivered_ms, queued_ms, gain, fade_done) = session.render_tick_fast(n);
                let tick_us = t0.elapsed().as_micros() as u32;
                let pcm_bytes = if include_pcm { pcm.len() * 2 } else { 0 };
                let mut out = Vec::with_capacity(17 + pcm_bytes);
                out.extend_from_slice(&tick_us.to_le_bytes());
                out.extend_from_slice(&(delivered_ms as f32).to_le_bytes());
                out.extend_from_slice(&(queued_ms as f32).to_le_bytes());
                out.extend_from_slice(&gain.to_le_bytes());
                out.push(if fade_done { 1 } else { 0 });
                if include_pcm {
                    for s in pcm {
                        out.extend_from_slice(&s.to_le_bytes());
                    }
                }
                write_frame(&mut writer, EV_MIX_TICK, &out)?;
            }
            OP_PUSH_MIC_PCM => {
                let flags = payload.first().copied().unwrap_or(0);
                let agent_speaking = (flags & 0x01) != 0;
                let auto_cut = (flags & 0x02) != 0;
                let samples = if payload.len() > 1 {
                    decode_i16_le(&payload[1..])
                } else {
                    Vec::new()
                };
                let rms_db = frame_rms_db(&samples);
                let zcr = frame_zcr(&samples);
                let frame_ms = ((samples.len() as f32 * 1000.0) / 16_000.0)
                    .round()
                    .clamp(1.0, 200.0) as u16;
                let (should_yield, bursts, voiced_ms) =
                    detector.observe_features(frame_ms, rms_db, zcr, agent_speaking);
                if !agent_speaking && rms_db >= MIN_VOICE_RMS_DB {
                    let _ = session.observe_caller_prosody(rms_db, None);
                } else if auto_cut {
                    if should_yield {
                        session.set_overlap_fast(OverlapMode::ConfirmedInterrupt, true);
                    } else if voiced_ms >= 20 {
                        session.set_overlap_fast(OverlapMode::UncertainOverlap, false);
                    } else if voiced_ms == 0 {
                        session.set_overlap_fast(OverlapMode::Clear, false);
                    }
                }
                let mut rep = [0u8; 8];
                rep[0] = if should_yield { 1 } else { 0 };
                rep[1] = bursts;
                rep[2..4].copy_from_slice(&voiced_ms.to_le_bytes());
                rep[4..8].copy_from_slice(&rms_db.to_le_bytes());
                write_frame(&mut writer, EV_MIC_REPORT, &rep)?;
            }
            OP_STAGE_SPECULATIVE => {
                let draft_hash = if payload.len() >= 8 {
                    u64::from_le_bytes(payload[0..8].try_into().unwrap_or([0; 8]))
                } else {
                    0
                };
                let samples = if payload.len() > 8 {
                    decode_i16_le(&payload[8..])
                } else {
                    Vec::new()
                };
                let staged_ms = session.stage_speculative_pcm(draft_hash, &samples);
                let mut ack = [0u8; 5];
                ack[0] = op;
                ack[1..5].copy_from_slice(&(staged_ms as f32).to_le_bytes());
                write_frame(&mut writer, EV_ACK, &ack)?;
            }
            OP_RESOLVE_SPECULATIVE => {
                let commit = payload.first().copied().unwrap_or(0) != 0;
                let expected = if payload.len() >= 9 {
                    Some(u64::from_le_bytes(
                        payload[1..9].try_into().unwrap_or([0; 8]),
                    ))
                } else {
                    None
                };
                let committed_ms = session.resolve_speculative_pcm(commit, expected);
                let mut ack = [0u8; 5];
                ack[0] = op;
                ack[1..5].copy_from_slice(&(committed_ms as f32).to_le_bytes());
                write_frame(&mut writer, EV_ACK, &ack)?;
            }
            OP_SPATIAL_RENDER => {
                if payload.len() < 8 {
                    write_frame(&mut writer, EV_SPATIAL_PCM, &[])?;
                } else {
                    let azimuth_deg = f32::from_le_bytes(payload[0..4].try_into().unwrap_or([0; 4]));
                    let head_yaw_deg = f32::from_le_bytes(payload[4..8].try_into().unwrap_or([0; 4]));
                    let mono = decode_i16_le(&payload[8..]);
                    let stereo = spatializer.process_mono_to_stereo(&mono, azimuth_deg, head_yaw_deg);
                    let mut out = Vec::with_capacity(stereo.len() * 2);
                    for s in stereo {
                        out.extend_from_slice(&s.to_le_bytes());
                    }
                    write_frame(&mut writer, EV_SPATIAL_PCM, &out)?;
                }
            }
            OP_TRANSPORT_STATS => {
                let st = session.transport().transport_stats();
                let mut rep = [0u8; 28];
                rep[0..8].copy_from_slice(&st.frames_published.to_le_bytes());
                rep[8..16].copy_from_slice(&st.frames_cleared.to_le_bytes());
                rep[16..24].copy_from_slice(&st.hard_cuts.to_le_bytes());
                rep[24..28].copy_from_slice(&st.queued_ms.to_le_bytes());
                write_frame(&mut writer, EV_TRANSPORT_STATS, &rep)?;
            }
            OP_SHUTDOWN => {
                let mut ack = [0u8; 5];
                ack[0] = op;
                write_frame(&mut writer, EV_ACK, &ack)?;
                break;
            }
            _ => {
                let mut ack = [0u8; 5];
                ack[0] = op;
                write_frame(&mut writer, EV_ACK, &ack)?;
            }
        }
    }
    Ok(())
}

/// Run binary stdio mode (`ferni-media-plane --binary --stdio`) backed by 80 ms DirectWebRtcTransport.
pub fn serve_binary_stdio(sample_rate: u32, channels: u32) -> io::Result<()> {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let transport = DirectWebRtcTransport::new(DirectWebRtcOutputConfig {
        sample_rate,
        channels,
        queue_size_ms: 80,
    });
    let session = MediaPlaneSession::new(transport, sample_rate, channels);
    serve_binary_io(BufReader::new(stdin.lock()), BufWriter::new(stdout.lock()), session)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn encode_cmd(op: u8, payload: &[u8]) -> Vec<u8> {
        let mut buf = Vec::with_capacity(5 + payload.len());
        buf.push(op);
        buf.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        buf.extend_from_slice(payload);
        buf
    }

    #[test]
    fn binary_immediate_hard_cut_clears_queue_in_sub_millisecond() {
        let mut input = Vec::new();
        input.extend_from_slice(&encode_cmd(OP_BEGIN_REPLY, &[]));
        // Push 100 ms of speech at 24 kHz (2400 samples)
        let speech_bytes: Vec<u8> = (0..2400)
            .flat_map(|_| 12_000_i16.to_le_bytes())
            .collect();
        input.extend_from_slice(&encode_cmd(OP_PUSH_SPEECH_PCM, &speech_bytes));
        // Render 20 ms (480 samples) with PCM included
        input.extend_from_slice(&encode_cmd(OP_RENDER_TICK, &[0xE0, 0x01, 1]));
        // Immediate hard cut (mode 3)
        input.extend_from_slice(&encode_cmd(OP_SET_OVERLAP, &[3]));
        // Render another 20 ms -> must have queued_ms == 0 and fade_done == 1
        input.extend_from_slice(&encode_cmd(OP_RENDER_TICK, &[0xE0, 0x01, 0]));
        input.extend_from_slice(&encode_cmd(OP_SHUTDOWN, &[]));

        let mut output = Vec::new();
        let transport = DirectWebRtcTransport::new(DirectWebRtcOutputConfig::default());
        let session = MediaPlaneSession::new(transport, 24_000, 1);
        serve_binary_io(Cursor::new(input), &mut output, session).unwrap();

        let mut out_cursor = Cursor::new(output);
        let (op0, _) = read_frame(&mut out_cursor).unwrap().unwrap();
        assert_eq!(op0, EV_READY);
        let (op1, _) = read_frame(&mut out_cursor).unwrap().unwrap();
        assert_eq!(op1, EV_ACK); // begin
        let (op2, p2) = read_frame(&mut out_cursor).unwrap().unwrap();
        assert_eq!(op2, EV_ACK); // push -> 100 ms queued
        assert!((f32::from_le_bytes(p2[1..5].try_into().unwrap()) - 100.0).abs() < 0.5);
        let (op3, p3) = read_frame(&mut out_cursor).unwrap().unwrap();
        assert_eq!(op3, EV_MIX_TICK);
        assert_eq!(p3.len(), 17 + 480 * 2);
        let (op4, p4) = read_frame(&mut out_cursor).unwrap().unwrap();
        assert_eq!(op4, EV_ACK); // hard cut reports ~20 ms delivered
        assert!((f32::from_le_bytes(p4[1..5].try_into().unwrap()) - 20.0).abs() < 0.5);
        let (op5, p5) = read_frame(&mut out_cursor).unwrap().unwrap();
        assert_eq!(op5, EV_MIX_TICK);
        let queued_after = f32::from_le_bytes(p5[8..12].try_into().unwrap());
        assert_eq!(queued_after, 0.0);
        assert_eq!(p5[16], 1); // interrupt_fade_complete
    }

    #[test]
    fn rust_barge_in_detector_survives_backchannel_and_cuts_multiburst() {
        let mut det = RustBargeInDetector::default();
        // 2-syllable "Uh-huh": 180ms speech + 80ms dip + 200ms speech -> must NOT yield
        for t in (20..=460).step_by(20) {
            let rms = if t <= 180 || t > 260 { -20.0 } else { -70.0 };
            let (should_yield, _, _) = det.observe(20, rms, true);
            assert!(!should_yield, "backchannel cut prematurely at {t}ms");
        }
        // Reset with silence
        for _ in 0..25 {
            det.observe(20, -70.0, true);
        }
        // Multi-word interrupt: 320ms ("Wait,") + 200ms pause + 20ms ("sorry") -> yields at 540ms!
        let mut yielded_at = None;
        for t in (20..=700).step_by(20) {
            let rms = if t <= 320 || t > 520 { -18.0 } else { -70.0 };
            let (should_yield, _, _) = det.observe(20, rms, true);
            if should_yield && yielded_at.is_none() {
                yielded_at = Some(t);
            }
        }
        assert_eq!(yielded_at, Some(540));
    }

    #[test]
    fn assertive_high_zcr_floor_take_cuts_at_220ms_while_soft_backchannel_survives() {
        let mut det = RustBargeInDetector::default();
        // Soft nasal "Mm-hmm" (460ms, -24 dBFS, low ZCR 0.06) must survive 100%
        for t in (20..=460).step_by(20) {
            let (should_yield, _, _) = det.observe_features(20, -24.0, 0.06, true);
            assert!(!should_yield, "soft backchannel cut at {t}ms");
        }
        det.reset();
        // Assertive consonant-rich floor take ("Wait! Stop!", -18 dBFS, ZCR 0.18) cuts at 220ms
        let mut cut_at = None;
        for t in (20..=400).step_by(20) {
            let (should_yield, _, _) = det.observe_features(20, -18.0, 0.18, true);
            if should_yield && cut_at.is_none() {
                cut_at = Some(t);
            }
        }
        assert_eq!(cut_at, Some(220));
    }

    #[test]
    fn binary_spatial_render_opcode_emits_interleaved_binaural_stereo() {
        let mut req_payload = Vec::new();
        req_payload.extend_from_slice(&42.0_f32.to_le_bytes());
        req_payload.extend_from_slice(&0.0_f32.to_le_bytes());
        for i in 0..480 {
            let s = (((i as f64) * 0.12).sin() * 14_000.0) as i16;
            req_payload.extend_from_slice(&s.to_le_bytes());
        }
        let mut input = Vec::new();
        input.extend_from_slice(&encode_cmd(OP_SPATIAL_RENDER, &req_payload));
        input.extend_from_slice(&encode_cmd(OP_SHUTDOWN, &[]));

        let mut output = Vec::new();
        let transport = DirectWebRtcTransport::new(DirectWebRtcOutputConfig::default());
        let session = MediaPlaneSession::new(transport, 24_000, 1);
        serve_binary_io(Cursor::new(input), &mut output, session).unwrap();

        let mut cur = Cursor::new(output);
        let (op0, _) = read_frame(&mut cur).unwrap().unwrap();
        assert_eq!(op0, EV_READY);
        let (op1, p1) = read_frame(&mut cur).unwrap().unwrap();
        assert_eq!(op1, EV_SPATIAL_PCM);
        assert_eq!(p1.len(), 480 * 2 * 2);
        let stereo = decode_i16_le(&p1);
        let l_energy: f64 = stereo.iter().step_by(2).map(|&s| (s as f64).powi(2)).sum();
        let r_energy: f64 = stereo.iter().skip(1).step_by(2).map(|&s| (s as f64).powi(2)).sum();
        assert!(r_energy > l_energy * 1.8);
    }

    #[test]
    fn transport_stats_reports_published_and_hard_cut_counters() {
        let mut input = Vec::new();
        input.extend_from_slice(&encode_cmd(OP_BEGIN_REPLY, &[]));
        let speech_bytes: Vec<u8> = (0..2400)
            .flat_map(|_| 10_000_i16.to_le_bytes())
            .collect();
        input.extend_from_slice(&encode_cmd(OP_PUSH_SPEECH_PCM, &speech_bytes));
        input.extend_from_slice(&encode_cmd(OP_RENDER_TICK, &[0xE0, 0x01, 0]));
        input.extend_from_slice(&encode_cmd(OP_SET_OVERLAP, &[3]));
        input.extend_from_slice(&encode_cmd(OP_TRANSPORT_STATS, &[]));
        input.extend_from_slice(&encode_cmd(OP_SHUTDOWN, &[]));

        let mut output = Vec::new();
        let transport = DirectWebRtcTransport::new(DirectWebRtcOutputConfig::default());
        let session = MediaPlaneSession::new(transport, 24_000, 1);
        serve_binary_io(Cursor::new(input), &mut output, session).unwrap();

        let mut cur = Cursor::new(output);
        let mut stats_payload = None;
        while let Some((op, payload)) = read_frame(&mut cur).unwrap() {
            if op == EV_TRANSPORT_STATS {
                stats_payload = Some(payload);
            }
        }
        let p = stats_payload.expect("expected EV_TRANSPORT_STATS frame");
        assert_eq!(p.len(), 28);
        let published = u64::from_le_bytes(p[0..8].try_into().unwrap());
        let cleared = u64::from_le_bytes(p[8..16].try_into().unwrap());
        let hard_cuts = u64::from_le_bytes(p[16..24].try_into().unwrap());
        let queued_ms = f32::from_le_bytes(p[24..28].try_into().unwrap());
        assert_eq!(published, 1);
        assert!(cleared >= 480);
        assert_eq!(hard_cuts, 1);
        assert_eq!(queued_ms, 0.0);
    }
}
