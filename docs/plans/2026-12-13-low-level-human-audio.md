# Low-Level Human Audio Plane (LiveKit + Rust)

Date: 2026-12-13
Branch: `feat/low-level-human-audio` (branched from `origin/main`)

## Goal

Move Ferni's real-time sensing, turn-taking, and full-duplex output physics below JS/text
heuristics into zero-allocation Rust DSP + ONNX sidecars tightly coupled to LiveKit's
`AudioStream`, `AudioSource`, and Data Channels — all gated behind off-by-default flags.

## Architecture Overview

```
LiveKit Mic AudioStream (16 kHz)
   │
   ▼ (single NAPI hop: NativeSessionAudioPipeline)
┌──────────────────────────────────────────────────────────┐
│ apps/rust-audio                                          │
│  1. SubbandAec (partitioned FD-NLMS + coherence DT gate) │
│  2. AudioProcessor (YIN F0, jitter/shimmer/HNR/events)   │
│  3. AcousticPerception (F0 slope, lengthening, creak,    │
│     pre-speech inhale, doorbell/cough/laugh/sniffle,     │
│     mic proximity / direct-to-reverb)                    │
│  4. VocalEntrainer (bounded pace/loudness/warmth mirror) │
└──────────────┬───────────────────────────────────────────┘
               │ echo-cleaned PCM + acoustic snapshot
               ▼
┌──────────────────────────────────────────────────────────┐
│ apps/rust-perf (ort ONNX + rustfft)                      │
│  - NativeSpeakerVerifier (ONNX or 32-dim Mel voiceprint) │
│    -> primarySpeakerScore / isSecondarySpeaker           │
│  - NativeAcousticEot (ONNX Smart Turn or prosodic EOT    │
│    + inhale hold + WebRTC RTT/jitter grace)              │
└──────────────┬───────────────────────────────────────────┘
               │ overlap decision + entrainment targets
               ▼
┌──────────────────────────────────────────────────────────┐
│ apps/rust-audio: NativeDuplexMixer (20 ms paced ticks)   │
│  L1: -58 dBFS room air (no WebRTC comfort-noise cliffs)  │
│  L2: Reflexive breaths/sighs/backchannel overlays        │
│  L3: Primary TTS with duck-then-yield barge-in physics   │
│      (uncertain -> -8 dB duck / swell; confirm -> 40 ms  │
│      cosine fade + exact deliveredSpeechMs -> ledger)    │
│  L4: Envelope-follower sidechain-ducked music            │
│  + Optional stereo pan (-1..1) for multi-persona calls   │
└──────────────┬───────────────────────────────────────────┘
               ▼
LiveKit AudioSource (40-60 ms tight queue) ──► AEC reference ring
```

## Off-by-Default Flags

| Flag | Default | Owner | Scope |
|---|---|---|---|
| `RUST_SUBBAND_AEC` | `off` | `voice` | Sub-band NLMS AEC + echo-cleaned mic frames (`rust-aec-bridge.ts`) |
| `DUPLEX_AUDIO_MIXER` | `off` | `voice` | Tight-paced 4-layer mixer + duck-then-yield barge-in (`duplex-audio-output.ts`) |
| `RUST_ACOUSTIC_EOT` | `off` | `voice` | Single-hop perception, live speaker verification & acoustic EOT (`rust-human-perception.ts`) |
| `VOCAL_ENTRAINMENT` | `off` | `voice` | Closed-loop caller loudness/pace/warmth mirroring + client route/WebRTC telemetry (`client-audio-telemetry.ts`) |
| `AIRPODS_HEAD_MOTION` | `off` | `voice` | AirPods 6-DOF head gestures (`nod`, `shake`, `turned_away`, `tilt_thinking`) steering overlap, duplex ducking & EOT |
| `AUDIO_DIRECT_TURN` | `off` | `voice` | Bounded 16 kHz WAV multimodal attachment to Gemini Flash on high-affect or tone-ambiguous turns (`audio-direct-turn.ts`) |
| `RUST_VAP_PROJECTION` | `off` | `voice` | 50 Hz dual-channel Rust Voice Activity Projection (256 futures) for pre-silence speculative shift & backchannel slots |
| `EXPRESSIVE_TTS_PROSODY` | `off` | `voice` | Context-conditioned Cartesia Sonic-3 / ElevenLabs expressive prosody tags, speed & emotion controls (`expressive-prosody-controller.ts`) |
| `LONGITUDINAL_ACOUSTIC_MEMORY` | `off` | `voice` | Turn-1 comparison against anonymized 30-day rolling numeric vocal baseline (`longitudinal-baseline.ts`, zero raw audio) |
| `RUST_MEDIA_PLANE` | `off` | `voice` | Out-of-process Rust audio media-plane sidecar (`apps/rust-media-plane` + `rust-media-plane-client.ts`) isolating real-time DSP from Node.js GC |

## PR Splitting Plan (<=400 reviewable lines per PR)

Because `AGENTS.md` targets <=400 reviewable lines per PR, this worktree can be shipped cleanly as sequential PRs from `origin/main`:

1. **PR 1 — Rust Sub-Band AEC & Acoustic Perception**: `apps/rust-audio/src/{subband_aec,acoustic_perception,entrainment,session_pipeline}.rs`, `RUST_SUBBAND_AEC`, `rust-aec-bridge.ts`.
2. **PR 2 — Rust 4-Layer Duplex Mixer & Duck-Then-Yield Output**: `apps/rust-audio/src/duplex_mixer.rs`, `DUPLEX_AUDIO_MIXER`, `duplex-audio-output.ts`.
3. **PR 3 — Rust Speaker Verifier & Acoustic EOT Sidecars**: `apps/rust-perf/src/{speaker_verifier,acoustic_eot}.rs`, `RUST_ACOUSTIC_EOT`, `rust-human-perception.ts`.
4. **PR 4 — Closed-Loop Entrainment, LiveKit Telemetry Receiver & Unified Plane**: `VOCAL_ENTRAINMENT`, `client-audio-telemetry.ts`, `human-audio-plane.ts`, `session-gate.ts`, `turn-taking-wiring.ts`.
5. **PR 5 — Web & iOS Client Audio Telemetry Emitters**: `apps/web/src/services/audio-telemetry.ts`, `apps/ios-native/Packages/FerniVoice/Sources/FerniVoice/{AudioTelemetry,VoiceRoom,LiveKitVoiceRoom}.swift`.
6. **PR 6 — Frontier Trio (AirPods 6-DOF Head Motion, 50 Hz Rust VAP, Audio-Direct Gemini & TurnBench Scorer)**: `HeadMotionDetector.swift`, `apps/rust-perf/src/vap_engine.rs`, `rust-vap-projection.ts`, `audio-direct-turn.ts`, `scripts/voice-eval/temporal-physics.mjs`.
7. **PR 7 — Expressive TTS Prosody, Longitudinal Acoustic Memory & Native Rust Media Plane Sidecar**: `expressive-prosody-controller.ts`, `longitudinal-baseline.ts`, `apps/rust-media-plane/`, `rust-media-plane-client.ts`.

## Rollout & Verification

1. Run Rust unit tests in `apps/rust-audio` and `apps/rust-perf`.
2. Run Vitest unit + compiled-NAPI integration tests in `src/agents/multi-agent/__tests__/human-audio-plane.test.ts`.
3. Run `pnpm typecheck` and `pnpm quality:arch`.
4. Enable one flag at a time on dev (`lk agent update-secrets --project ferni-dev --config livekit.toml`) and verify with `scripts/voice-eval/`.
