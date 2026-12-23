/**
 * Binary mic PCM feed into the Rust media plane (`RUST_DIRECT_WEBRTC_MIC_LOOP`).
 *
 * When enabled and the session's `BinaryMediaPlaneClient` is up, forwards echo-cleaned
 * mic PCM to Rust `OP_PUSH_MIC_PCM` so its barge-in detector runs on the same frames as
 * Node's. Rust reports only: every push sends `autoCut = false`, so the Rust side never
 * flushes outgoing audio, and its report changes no mixer state. Cutting a reply stays
 * in Node, behind the same checks as every other cut.
 *
 * The sidecar starts asynchronously after the plane is built, so the client is read per
 * frame. Drops stale frames while an IPC call is in flight (no queue buildup) and fails
 * open if the sidecar is unavailable or closes.
 *
 * @module agents/multi-agent/rust-direct-webrtc-mic-loop
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { BinaryMediaPlaneClient } from './rust-media-plane-binary.js';

const log = createLogger({ module: 'RustDirectMicLoop' });

type MicPcmClient = Pick<BinaryMediaPlaneClient, 'pushMicPcm'>;

interface RustDirectMicLoop {
  readonly forwardMicPcm: (pcm: Int16Array, agentSpeaking: boolean) => void;
  readonly isActive: () => boolean;
}

interface RustDirectMicLoopOptions {
  /** The session's client, or null until its sidecar has started. */
  readonly getClient?: () => MicPcmClient | null;
  readonly env?: Env;
}

/** Whether mic PCM is fed to the Rust media plane's detector (off by default). */
export function rustDirectWebRtcMicLoopOn(env: Env = process.env): boolean {
  return flagOn('RUST_DIRECT_WEBRTC_MIC_LOOP', env);
}

/** Create a non-blocking, fail-open, report-only mic forwarder into the Rust media plane. */
export function createRustDirectMicLoop(options: RustDirectMicLoopOptions): RustDirectMicLoop {
  const { getClient } = options;
  const active = rustDirectWebRtcMicLoopOn(options.env) && getClient !== undefined;
  let inFlight = false;

  return {
    isActive: () => active,
    forwardMicPcm(pcm: Int16Array, agentSpeaking: boolean): void {
      if (!active || inFlight || pcm.length === 0) return;
      const client = getClient?.();
      if (!client) return;
      inFlight = true;
      void client
        .pushMicPcm(pcm, agentSpeaking, false)
        .then((report) => {
          if (report.shouldYield) {
            log.debug(
              { agentSpeaking, totalVoicedMs: report.totalVoicedMs },
              'Rust mic detector would yield (report only)'
            );
          }
        })
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    },
  };
}
