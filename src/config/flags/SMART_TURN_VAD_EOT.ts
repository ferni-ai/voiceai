import type { FlagSpec } from '../flag-spec.js';

// on: Pairs Cartesia Ink-2 streaming STT with LiveKit VAD + Rust Smart-Turn v3.2 ONNX + 50 Hz VAP endpointing (120-160 ms on complete turns, 580-950 ms hold on setup clauses/mid-thought pauses) to eliminate the ~1100 ms Ink-2 server EOT wait. Read in agents/model-provider/cartesia-cascade.ts and agents/multi-agent/smart-turn-vad-eot.ts.
export const SMART_TURN_VAD_EOT = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
