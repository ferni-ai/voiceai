/**
 * Zero-Node Binary Mic-to-Rust Hard-Cut Loop (`RUST_DIRECT_WEBRTC_MIC_LOOP`).
 *
 * When enabled and backed by an active `BinaryMediaPlaneClient`, forwards
 * echo-cleaned mic PCM directly to Rust `OP_PUSH_MIC_PCM` with `autoCut = true`
 * so confirmed barge-in executes the `< 20 us` Rust `DirectWebRtcTransport`
 * hard-cut flush immediately on the media plane without waiting on Node timers.
 *
 * Drops stale frames while an IPC call is in flight (zero queue buildup) and
 * fails open cleanly if the sidecar is unavailable or closes.
 *
 * @module agents/multi-agent/rust-direct-webrtc-mic-loop
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import type { BinaryMediaPlaneClient } from './rust-media-plane-binary.js';

interface RustDirectMicLoop {
  readonly forwardMicPcm: (pcm: Int16Array, agentSpeaking: boolean) => void;
  readonly isActive: () => boolean;
}

interface RustDirectMicLoopOptions {
  readonly client: Pick<BinaryMediaPlaneClient, 'pushMicPcm'> | null;
  readonly onRustHardCut?: () => void;
  readonly env?: Env;
}

/** Whether the direct binary mic PCM -> Rust hard-cut loop is enabled (off by default). */
export function rustDirectWebRtcMicLoopOn(env: Env = process.env): boolean {
  return flagOn('RUST_DIRECT_WEBRTC_MIC_LOOP', env);
}

/** Create a non-blocking, fail-open binary mic forwarder into the Rust media plane. */
export function createRustDirectMicLoop(options: RustDirectMicLoopOptions): RustDirectMicLoop {
  const active = rustDirectWebRtcMicLoopOn(options.env) && options.client !== null;
  let inFlight = false;

  return {
    isActive: () => active,
    forwardMicPcm(pcm: Int16Array, agentSpeaking: boolean): void {
      if (!active || !options.client || inFlight || pcm.length === 0) return;
      inFlight = true;
      void options.client
        .pushMicPcm(pcm, agentSpeaking, true)
        .then((report) => {
          if (report.shouldYield) {
            options.onRustHardCut?.();
          }
        })
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    },
  };
}
