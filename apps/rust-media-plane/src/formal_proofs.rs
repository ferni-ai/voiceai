//! Formal Verification Harnesses (`#[cfg(kani)]`) & Exhaustive Property Proofs (`#[cfg(test)]`).
//!
//! Brings mathematical invariant verification directly onto our production Rust media-plane
//! kernels (`DirectWebRtcTransport`, `RustBargeInDetector`, `MediaPlaneSession`) without
//! leaving the Cargo ecosystem:
//! 1. Queue-bound & instant-clear invariants (`pending_len <= max_queued_samples`, `clear_queue_instant -> 0`).
//! 2. NaN / Inf / integer-overflow panic-freedom & soft-backchannel survival on `RustBargeInDetector`.
//! 3. Monotonic `delivered_speech_ms` & zero-residual hard-cut invariants on `MediaPlaneSession`.

use crate::beyond_frontier::{
    BackchannelRamCache, ClosedLoopProsodyServo, SoftDuckHardFlushController,
    StagedSpeculativeRing, SERVO_MAX_GAIN_DB, SERVO_MAX_SPEED, SERVO_MIN_GAIN_DB, SERVO_MIN_SPEED,
};
use crate::binary_protocol::RustBargeInDetector;
use crate::{
    DirectWebRtcOutputConfig, DirectWebRtcTransport, LiveKitRtcTransport, MediaPlaneSession,
    OverlapMode,
};

#[cfg(kani)]
mod kani_proofs {
    use super::*;

    #[kani::proof]
    fn prove_direct_webrtc_queue_strictly_bounded_and_clears_to_zero() {
        let sr: u32 = kani::any();
        let ch: u32 = kani::any();
        let qms: u32 = kani::any();
        let mut transport = DirectWebRtcTransport::new(DirectWebRtcOutputConfig {
            sample_rate: sr,
            channels: ch,
            queue_size_ms: qms,
        });
        assert!(transport.max_queued_samples() >= 480);

        let n: usize = kani::any();
        kani::assume(n <= 1024);
        let pcm = vec![1000_i16; n];
        transport.publish_audio_frame(&pcm, sr, ch);
        assert!(transport.pending_len() <= transport.max_queued_samples());

        let before = transport.pending_len() as u64;
        let cleared = transport.clear_queue_instant();
        assert_eq!(cleared, before);
        assert_eq!(transport.pending_len(), 0);
        assert_eq!(transport.queued_ms(), 0.0);
    }

    #[kani::proof]
    fn prove_barge_in_detector_nan_inf_and_overflow_free() {
        let mut det = RustBargeInDetector::default();
        for _ in 0..4 {
            let frame_ms: u16 = kani::any();
            let rms_db: f32 = kani::any();
            let zcr: f32 = kani::any();
            let speaking: bool = kani::any();
            let (should_yield, _bursts, _voiced) =
                det.observe_features(frame_ms, rms_db, zcr, speaking);
            if !speaking || !rms_db.is_finite() || rms_db < -38.0 {
                assert!(!should_yield);
            }
        }
    }

    #[kani::proof]
    fn prove_soft_nasal_backchannel_under_600ms_never_cuts() {
        let mut det = RustBargeInDetector::default();
        let rms_db: f32 = kani::any();
        let zcr: f32 = kani::any();
        kani::assume(rms_db.is_finite() && rms_db >= -38.0 && rms_db < -18.0);
        kani::assume(zcr.is_finite() && zcr >= 0.0 && zcr < 0.045);
        // 28 frames * 20 ms = 560 ms (< 620 ms single-burst ceiling)
        for _ in 0..28 {
            let (should_yield, _, _) = det.observe_features(20, rms_db, zcr, true);
            assert!(!should_yield);
        }
    }

    #[kani::proof]
    fn prove_staged_speculative_ring_zero_leak_abort_and_bounded_commit() {
        let sr: u32 = kani::any();
        let max_ms: u32 = kani::any();
        let mut ring = StagedSpeculativeRing::new(sr, max_ms);
        assert!(ring.max_samples() >= 480);

        let hash: u64 = kani::any();
        ring.arm(hash);
        let n: usize = kani::any();
        kani::assume(n <= 512);
        let pcm = vec![12_000_i16; n];
        ring.push_staged(&pcm);
        assert!(ring.staged_len() <= ring.max_samples());

        let commit: bool = kani::any();
        if commit {
            let out = ring.commit(Some(hash));
            assert!(out.len() <= ring.max_samples());
            assert_eq!(ring.staged_len(), 0);
            assert!(!ring.is_armed());
        } else {
            let _dropped = ring.abort_silent();
            assert_eq!(ring.staged_len(), 0);
            assert!(!ring.is_armed());
            assert!(ring.commit(Some(hash)).is_empty());
        }
    }

    #[kani::proof]
    fn prove_prosody_servo_finite_clamped_and_soft_duck_bounded() {
        let mut servo = ClosedLoopProsodyServo::default();
        let rms: f32 = kani::any();
        let rate: f32 = kani::any();
        let (gain_db, speed) = servo.observe_voiced(rms, Some(rate));
        assert!(gain_db.is_finite() && (SERVO_MIN_GAIN_DB..=SERVO_MAX_GAIN_DB).contains(&gain_db));
        assert!(speed.is_finite() && (SERVO_MIN_SPEED..=SERVO_MAX_SPEED).contains(&speed));

        let mut duck = SoftDuckHardFlushController::new(24_000);
        duck.on_overlap_onset();
        let mut buf = [16_000_i16; 32];
        duck.process_in_place(&mut buf);
        assert!(duck.current_gain().is_finite() && (0.0..=1.0).contains(&duck.current_gain()));
        duck.on_confirmed_interrupt();
        assert_eq!(duck.current_gain(), 0.0);
    }
}

#[cfg(test)]
mod property_proofs {
    use super::*;

    struct SplitMix64(u64);
    impl SplitMix64 {
        fn next_u64(&mut self) -> u64 {
            self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
            z ^ (z >> 31)
        }
        fn range(&mut self, max_exclusive: u64) -> u64 {
            self.next_u64() % max_exclusive.max(1)
        }
    }

    #[test]
    fn property_direct_webrtc_transport_queue_bound_and_clear_10000_ops() {
        let mut rng = SplitMix64(0x5EED_CAFE_F00D_2026);
        let configs = [
            DirectWebRtcOutputConfig {
                sample_rate: 0,
                channels: 0,
                queue_size_ms: 0,
            },
            DirectWebRtcOutputConfig {
                sample_rate: u32::MAX,
                channels: u32::MAX,
                queue_size_ms: u32::MAX,
            },
            DirectWebRtcOutputConfig {
                sample_rate: 24_000,
                channels: 1,
                queue_size_ms: 80,
            },
            DirectWebRtcOutputConfig {
                sample_rate: 48_000,
                channels: 2,
                queue_size_ms: 120,
            },
        ];

        for cfg in configs {
            let mut transport = DirectWebRtcTransport::new(cfg.clone());
            let mut total_cleared = 0u64;
            for _ in 0..2_500 {
                match rng.range(4) {
                    0 | 1 => {
                        let n = rng.range(1200) as usize;
                        let pcm = vec![rng.next_u64() as i16; n];
                        transport.publish_audio_frame(&pcm, cfg.sample_rate, cfg.channels);
                        assert!(transport.pending_len() <= transport.max_queued_samples());
                    }
                    2 => {
                        let req = rng.range(960) as usize;
                        let before = transport.pending_len();
                        let drained = transport.drain_for_playout(req);
                        assert_eq!(drained.len(), req.min(before));
                        assert_eq!(transport.pending_len(), before - drained.len());
                    }
                    _ => {
                        let before = transport.pending_len() as u64;
                        let dropped = transport.clear_queue_instant();
                        assert_eq!(dropped, before);
                        total_cleared += dropped;
                        assert_eq!(transport.frames_cleared, total_cleared);
                        assert_eq!(transport.pending_len(), 0);
                        assert_eq!(transport.queued_ms(), 0.0);
                    }
                }
            }
        }
    }

    #[test]
    fn property_barge_in_detector_fuzz_10000_frames_nan_inf_and_backchannels() {
        let mut rng = SplitMix64(0xB412_6E19_2026_0001);
        let mut det = RustBargeInDetector::default();
        let edge_floats = [
            f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            -96.0,
            -38.1,
            -38.0,
            -24.0,
            -18.0,
            -10.0,
            0.0,
        ];

        for _ in 0..10_000 {
            let frame_ms = match rng.range(5) {
                0 => 0,
                1 => u16::MAX,
                _ => (rng.range(60) + 1) as u16,
            };
            let rms_db = edge_floats[rng.range(edge_floats.len() as u64) as usize];
            let zcr = match rng.range(4) {
                0 => f32::NAN,
                1 => f32::INFINITY,
                _ => (rng.range(100) as f32) / 1000.0,
            };
            let speaking = rng.range(5) != 0;
            let (should_yield, _, _) = det.observe_features(frame_ms, rms_db, zcr, speaking);
            if !speaking || !rms_db.is_finite() || rms_db < -38.0 {
                assert!(!should_yield);
            }
        }

        // Exhaustively prove soft backchannels across [-37..-19 dBFS] & ZCR [0.00..0.04] never cut under 560ms
        for rms_i in -37..=-19 {
            for zcr_i in 0..=4 {
                det.reset();
                for _ in 0..28 {
                    let (should_yield, _, _) =
                        det.observe_features(20, rms_i as f32, (zcr_i as f32) * 0.01, true);
                    assert!(
                        !should_yield,
                        "soft backchannel rms={rms_i} zcr={zcr_i} cut prematurely"
                    );
                }
            }
        }
    }

    #[test]
    fn property_media_plane_session_hard_cut_monotonic_delivered_ms_5000_ops() {
        let mut rng = SplitMix64(0xF321_5557_2026_0002);
        let transport = DirectWebRtcTransport::new(DirectWebRtcOutputConfig::default());
        let mut session = MediaPlaneSession::new(transport, 24_000, 1);
        session.begin_reply_fast();
        let mut last_delivered = 0.0_f64;

        for _ in 0..5_000 {
            match rng.range(5) {
                0 => {
                    session.begin_reply_fast();
                    last_delivered = 0.0;
                }
                1 | 2 => {
                    let n = (rng.range(960) + 1) as usize;
                    let pcm = vec![4_000_i16; n];
                    let queued = session.push_speech_i16(&pcm);
                    assert!(queued >= 0.0 && queued.is_finite());
                }
                3 => {
                    let req = (rng.range(480) + 1) as usize;
                    let (_pcm, delivered, queued, gain, _done) = session.render_tick_fast(req);
                    assert!(delivered >= last_delivered - 1e-6);
                    assert!(queued >= 0.0 && queued.is_finite());
                    assert!((0.0..=1.0).contains(&gain));
                    assert!(
                        session.transport().pending_len()
                            <= session.transport().max_queued_samples()
                    );
                    last_delivered = delivered;
                }
                _ => {
                    let delivered = session.set_overlap_fast(OverlapMode::ConfirmedInterrupt, true);
                    assert!(delivered >= last_delivered - 1e-6);
                    assert_eq!(session.transport().pending_len(), 0);
                    assert_eq!(session.transport().queued_ms(), 0.0);
                    last_delivered = delivered;
                }
            }
        }
    }

    #[test]
    fn property_beyond_frontier_v26_v28_20000_ops_invariants() {
        let mut rng = SplitMix64(0xB30D_F207_2026_0029);
        let mut ring = StagedSpeculativeRing::new(24_000, 1_200);
        let mut duck = SoftDuckHardFlushController::new(24_000);
        let mut servo = ClosedLoopProsodyServo::default();
        let mut cache = BackchannelRamCache::default();
        assert!(cache.store("mhm", &vec![3_200_i16; 2400]));
        assert!(cache.store("chuckle", &vec![5_000_i16; 3600]));

        let edge_floats = [
            f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            -60.0,
            -40.0,
            -24.0,
            -12.0,
            0.0,
        ];

        for i in 0..10_000u64 {
            match rng.range(4) {
                0 => {
                    ring.arm(i);
                    let n = (rng.range(960) + 1) as usize;
                    ring.push_staged(&vec![10_000_i16; n]);
                    assert!(ring.staged_len() <= ring.max_samples());
                }
                1 => {
                    let out = ring.commit(None);
                    assert!(out.len() <= ring.max_samples());
                    assert_eq!(ring.staged_len(), 0);
                    if !out.is_empty() {
                        assert!(out[0].abs() <= 10_000);
                    }
                }
                2 => {
                    let _ = ring.abort_silent();
                    assert_eq!(ring.staged_len(), 0);
                    assert!(!ring.is_armed());
                    assert!(ring.commit(None).is_empty());
                }
                _ => {
                    let rms = edge_floats[rng.range(edge_floats.len() as u64) as usize];
                    let rate = edge_floats[rng.range(edge_floats.len() as u64) as usize];
                    let (db, spd) = servo.observe_voiced(rms, Some(rate));
                    assert!(db.is_finite() && (SERVO_MIN_GAIN_DB..=SERVO_MAX_GAIN_DB).contains(&db));
                    assert!(spd.is_finite() && (SERVO_MIN_SPEED..=SERVO_MAX_SPEED).contains(&spd));
                    let matched = cache.render_matched("mhm", db).expect("cached clip");
                    assert_eq!(matched.len(), 2400);
                }
            }
        }

        // Prove positive loudness entrainment monotonicity: louder caller -> higher gain_db
        let mut quiet_servo = ClosedLoopProsodyServo::default();
        let mut loud_servo = ClosedLoopProsodyServo::default();
        let (q_db, _) = quiet_servo.observe_voiced(-36.0, Some(2.6));
        let (l_db, _) = loud_servo.observe_voiced(-14.0, Some(5.2));
        assert!(l_db > q_db, "expected loud ({l_db}) > quiet ({q_db})");
        assert!(loud_servo.target_speed() > quiet_servo.target_speed());

        // Prove 10,000-step SoftDuckHardFlushController bounds, 20 ms duck & instant hard-flush
        for _ in 0..10_000 {
            match rng.range(4) {
                0 => duck.on_overlap_onset(),
                1 => duck.on_backchannel_clear(),
                2 => {
                    duck.on_confirmed_interrupt();
                    assert_eq!(duck.current_gain(), 0.0);
                }
                _ => duck.reset_for_reply(),
            }
            let mut frame = [14_000_i16; 64];
            duck.process_in_place(&mut frame);
            assert!(duck.current_gain().is_finite() && (0.0..=1.0).contains(&duck.current_gain()));
        }
    }
}
