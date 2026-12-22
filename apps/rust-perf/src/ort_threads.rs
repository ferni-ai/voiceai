//! Shared ONNX Runtime thread-pool sizing helpers for low-jitter voice containers.
//!
//! Defaults to single-threaded intra-op and inter-op execution with spin-waiting disabled so
//! concurrent Silero VAD, Smart-Turn EOT, ECAPA speaker verification, and LiveKit RTC audio
//! threads never oversubscribe or spin-thrash a 4-vCPU LiveKit Cloud worker.

/// Parse a bounded positive thread count from the first valid environment variable in `keys`.
pub fn parse_thread_env(keys: &[&str], default: usize, min: usize, max: usize) -> usize {
    for key in keys {
        if let Ok(raw) = std::env::var(key) {
            if let Ok(parsed) = raw.trim().parse::<usize>() {
                if parsed > 0 {
                    return parsed.clamp(min, max);
                }
            }
        }
    }
    default.clamp(min, max)
}

/// Intra-op thread count for Rust `ort` perception sessions (`ORT_INTRA_OP_NUM_THREADS` or
/// `ORT_NUM_THREADS`, default `1`, clamped `1..=4`).
pub fn intra_op_threads() -> usize {
    parse_thread_env(&["ORT_INTRA_OP_NUM_THREADS", "ORT_NUM_THREADS"], 1, 1, 4)
}

/// Inter-op thread count for Rust `ort` perception sessions (`ORT_INTER_OP_NUM_THREADS`,
/// default `1`, clamped `1..=2`).
pub fn inter_op_threads() -> usize {
    parse_thread_env(&["ORT_INTER_OP_NUM_THREADS"], 1, 1, 2)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_to_single_threaded_when_env_absent() {
        assert_eq!(parse_thread_env(&["__FERNI_MISSING_ORT_TEST_VAR__"], 1, 1, 4), 1);
        assert_eq!(parse_thread_env(&["__FERNI_MISSING_ORT_TEST_VAR__"], 1, 1, 2), 1);
    }
}
