//! Lock-free per-session atomic microsecond accumulators for Rust DSP stages.
//!
//! Zero per-frame heap allocation and zero mutex contention on the audio hot path:
//! processors hold either a pre-bound `Arc<SessionStageTiming>` or fall back to
//! the static `DEFAULT_TIMING` instance, updating `AtomicU64` counters with
//! monotonic duration guards (never negative, saturating arithmetic).

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::time::Instant;

pub const MAX_TIMING_SESSIONS: usize = 128;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DspStage {
    PreStt,
    PostTts,
    Tempo,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct StageTimingSnapshot {
    pub pre_stt_us: u64,
    pub post_tts_us: u64,
    pub tempo_us: u64,
    pub frame_count: u64,
    pub max_us: u64,
    pub pre_stt_frames: u64,
    pub post_tts_frames: u64,
    pub tempo_frames: u64,
    pub clamped_count: u64,
}

pub struct StageCounter {
    total_us: AtomicU64,
    frame_count: AtomicU64,
    max_us: AtomicU64,
}

impl StageCounter {
    pub const fn new() -> Self {
        Self {
            total_us: AtomicU64::new(0),
            frame_count: AtomicU64::new(0),
            max_us: AtomicU64::new(0),
        }
    }

    #[inline]
    pub fn record_us(&self, duration_us: u64) {
        self.total_us.fetch_add(duration_us, Ordering::Relaxed);
        self.frame_count.fetch_add(1, Ordering::Relaxed);
        self.max_us.fetch_max(duration_us, Ordering::Relaxed);
    }

    #[inline]
    pub fn snapshot(&self) -> (u64, u64, u64) {
        (
            self.total_us.load(Ordering::Acquire),
            self.frame_count.load(Ordering::Acquire),
            self.max_us.load(Ordering::Acquire),
        )
    }

    #[inline]
    pub fn take_delta(&self) -> (u64, u64, u64) {
        (
            self.total_us.swap(0, Ordering::AcqRel),
            self.frame_count.swap(0, Ordering::AcqRel),
            self.max_us.swap(0, Ordering::AcqRel),
        )
    }
}

pub struct SessionStageTiming {
    pre_stt: StageCounter,
    post_tts: StageCounter,
    tempo: StageCounter,
    clamped_count: AtomicU64,
}

impl SessionStageTiming {
    pub const fn new() -> Self {
        Self {
            pre_stt: StageCounter::new(),
            post_tts: StageCounter::new(),
            tempo: StageCounter::new(),
            clamped_count: AtomicU64::new(0),
        }
    }

    #[inline]
    pub fn record_pre_stt_us(&self, duration_us: u64) {
        self.pre_stt.record_us(duration_us);
    }

    #[inline]
    pub fn record_post_tts_us(&self, duration_us: u64) {
        self.post_tts.record_us(duration_us);
    }

    #[inline]
    pub fn record_tempo_us(&self, duration_us: u64) {
        self.tempo.record_us(duration_us);
    }

    /// Monotonic interval guard: clamps inverted bounds (`end_us < start_us`) to 0.
    #[inline]
    pub fn record_interval_us(&self, stage: DspStage, start_us: u64, end_us: u64) -> u64 {
        let delta = if end_us < start_us {
            self.clamped_count.fetch_add(1, Ordering::Relaxed);
            0
        } else {
            end_us - start_us
        };
        match stage {
            DspStage::PreStt => self.record_pre_stt_us(delta),
            DspStage::PostTts => self.record_post_tts_us(delta),
            DspStage::Tempo => self.record_tempo_us(delta),
        }
        delta
    }

    fn build_snapshot(
        pre: (u64, u64, u64),
        post: (u64, u64, u64),
        tempo: (u64, u64, u64),
        clamped_count: u64,
    ) -> StageTimingSnapshot {
        StageTimingSnapshot {
            pre_stt_us: pre.0,
            post_tts_us: post.0,
            tempo_us: tempo.0,
            frame_count: pre.1.saturating_add(post.1).saturating_add(tempo.1),
            max_us: pre.2.max(post.2).max(tempo.2),
            pre_stt_frames: pre.1,
            post_tts_frames: post.1,
            tempo_frames: tempo.1,
            clamped_count,
        }
    }

    pub fn snapshot(&self) -> StageTimingSnapshot {
        Self::build_snapshot(
            self.pre_stt.snapshot(),
            self.post_tts.snapshot(),
            self.tempo.snapshot(),
            self.clamped_count.load(Ordering::Acquire),
        )
    }

    pub fn take_delta(&self) -> StageTimingSnapshot {
        Self::build_snapshot(
            self.pre_stt.take_delta(),
            self.post_tts.take_delta(),
            self.tempo.take_delta(),
            self.clamped_count.swap(0, Ordering::AcqRel),
        )
    }
}

static DEFAULT_TIMING: SessionStageTiming = SessionStageTiming::new();

lazy_static::lazy_static! {
    static ref SESSION_TIMINGS: RwLock<HashMap<String, Arc<SessionStageTiming>>> =
        RwLock::new(HashMap::new());
}

#[inline]
pub fn default_timing() -> &'static SessionStageTiming {
    &DEFAULT_TIMING
}

#[inline]
pub fn elapsed_us(started: Instant) -> u64 {
    let raw = started.elapsed().as_micros();
    if raw > u64::MAX as u128 { u64::MAX } else { raw as u64 }
}

pub fn get_or_create_session(session_id: &str) -> Arc<SessionStageTiming> {
    if let Ok(map) = SESSION_TIMINGS.read() {
        if let Some(existing) = map.get(session_id) {
            return Arc::clone(existing);
        }
    }
    if let Ok(mut map) = SESSION_TIMINGS.write() {
        if let Some(existing) = map.get(session_id) {
            return Arc::clone(existing);
        }
        if map.len() >= MAX_TIMING_SESSIONS {
            if let Some(oldest_key) = map.keys().next().cloned() {
                map.remove(&oldest_key);
            }
        }
        let entry = Arc::new(SessionStageTiming::new());
        map.insert(session_id.to_string(), Arc::clone(&entry));
        return entry;
    }
    Arc::new(SessionStageTiming::new())
}

pub fn read_stage_timing(session_id: Option<&str>, reset: bool) -> StageTimingSnapshot {
    if let Some(id) = session_id {
        if let Ok(map) = SESSION_TIMINGS.read() {
            if let Some(entry) = map.get(id) {
                return if reset { entry.take_delta() } else { entry.snapshot() };
            }
        }
        return StageTimingSnapshot::default();
    }
    if reset { DEFAULT_TIMING.take_delta() } else { DEFAULT_TIMING.snapshot() }
}

pub fn remove_session(session_id: &str) -> bool {
    SESSION_TIMINGS.write().map(|mut m| m.remove(session_id).is_some()).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    #[test]
    fn stage_timing_zero_initialized_and_accumulates_lock_free() {
        let timing = Arc::new(SessionStageTiming::new());
        assert_eq!(timing.snapshot(), StageTimingSnapshot::default());
        let handles: Vec<_> = (0..4)
            .map(|idx| {
                let t = Arc::clone(&timing);
                thread::spawn(move || {
                    for i in 1..=25u64 {
                        t.record_pre_stt_us(100 + idx);
                        t.record_post_tts_us(200 + i);
                        t.record_tempo_us(50);
                    }
                })
            })
            .collect();
        for h in handles {
            h.join().expect("thread join");
        }
        let snap = timing.snapshot();
        assert_eq!((snap.pre_stt_frames, snap.post_tts_frames, snap.tempo_frames), (100, 100, 100));
        assert_eq!((snap.frame_count, snap.tempo_us, snap.max_us, snap.clamped_count), (300, 5000, 225, 0));
    }

    #[test]
    fn stage_timing_monotonic_guard_clamps_inverted_intervals() {
        let timing = SessionStageTiming::new();
        assert_eq!(timing.record_interval_us(DspStage::PreStt, 500, 300), 0);
        assert_eq!(timing.record_interval_us(DspStage::PostTts, 100, 260), 160);
        assert_eq!(timing.record_interval_us(DspStage::Tempo, 900, 899), 0);
        let snap = timing.snapshot();
        assert_eq!((snap.pre_stt_us, snap.post_tts_us, snap.tempo_us, snap.clamped_count, snap.max_us), (0, 160, 0, 2, 160));
    }

    #[test]
    fn stage_timing_take_delta_drains_cleanly_for_consecutive_turns() {
        let timing = SessionStageTiming::new();
        timing.record_pre_stt_us(120);
        timing.record_post_tts_us(340);
        timing.record_tempo_us(80);
        let turn1 = timing.take_delta();
        assert_eq!((turn1.pre_stt_us, turn1.post_tts_us, turn1.tempo_us, turn1.frame_count, turn1.max_us), (120, 340, 80, 3, 340));
        assert_eq!(timing.snapshot(), StageTimingSnapshot::default());
        timing.record_pre_stt_us(45);
        let turn2 = timing.take_delta();
        assert_eq!((turn2.pre_stt_us, turn2.frame_count, turn2.max_us), (45, 1, 45));
    }

    #[test]
    fn stage_timing_session_registry_isolates_and_removes_sessions() {
        let (sid_a, sid_b) = ("stage-timing-test-a", "stage-timing-test-b");
        get_or_create_session(sid_a).record_pre_stt_us(210);
        get_or_create_session(sid_b).record_post_tts_us(420);
        assert_eq!(read_stage_timing(Some(sid_a), false).pre_stt_us, 210);
        assert_eq!(read_stage_timing(Some(sid_b), true).post_tts_us, 420);
        assert_eq!(read_stage_timing(Some(sid_b), false).post_tts_us, 0);
        assert!(remove_session(sid_a) && remove_session(sid_b) && !remove_session(sid_a));
    }

    #[test]
    fn stage_timing_elapsed_us_is_always_non_negative() {
        assert!(elapsed_us(Instant::now()) < 10_000_000);
    }
}
