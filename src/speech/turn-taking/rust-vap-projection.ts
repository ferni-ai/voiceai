/**
 * 50 Hz Dual-Channel Rust Voice Activity Projection Bridge (`RUST_VAP_PROJECTION`, off by default).
 *
 * Wraps `NativeVapEngine` from `@ferni/perf`, continuously projecting the 256-future joint
 * speech distribution over the next 2.0 seconds to trigger:
 * - `speculativeTrigger`: pre-warm Gemini + Cartesia 200-400 ms *before* caller stops speaking
 * - `backchannelTrigger`: millisecond-accurate "mm-hmm" window during long caller monologues
 * - `pInterrupt`: imminent genuine barge-in probability (fused with AirPods head-shake)
 *
 * Fails open cleanly when native bindings are unavailable.
 *
 * @module speech/turn-taking/rust-vap-projection
 */

import { createRequire } from 'node:module';
import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'RustVapProjection' });
const require = createRequire(import.meta.url);

export function rustVapProjectionOn(env: Env = process.env): boolean {
  return flagOn('RUST_VAP_PROJECTION', env);
}

interface VapStepSignal {
  readonly callerActivity: number;
  readonly agentActivity: number;
  readonly terminalF0SlopeHzPerS: number;
  readonly energyTrendDbPerS: number;
  readonly finalSyllableLengthening: number;
  readonly hasTrailingInhale: boolean;
  readonly headGestureThinking?: boolean;
  readonly headGestureShake?: boolean;
}

export interface VapProjectionReport {
  readonly pNowCaller: number;
  readonly pFutureCaller: number;
  readonly pShift: number;
  readonly pHold: number;
  readonly pBackchannel: number;
  readonly pInterrupt: number;
  readonly speculativeTrigger: boolean;
  readonly backchannelTrigger: boolean;
  readonly entropy: number;
  readonly usingOnnx: boolean;
  readonly usingNativeVap: boolean;
}

interface NativeVapStepRawInput {
  callerActivity: number;
  agentActivity: number;
  terminalF0SlopeHzPerS: number;
  energyTrendDbPerS: number;
  finalSyllableLengthening: number;
  hasTrailingInhale: boolean;
  headGestureThinking?: boolean;
  headGestureShake?: boolean;
}

interface NativeVapStepRawOutput {
  pNowCaller: number;
  pFutureCaller: number;
  pShift: number;
  pHold: number;
  pBackchannel: number;
  pInterrupt: number;
  speculativeTrigger: boolean;
  backchannelTrigger: boolean;
  entropy: number;
  usingOnnx: boolean;
}

interface NativeVapEngineLike {
  step20Ms: (input: NativeVapStepRawInput) => NativeVapStepRawOutput;
  step20MsFast?: (input: NativeVapStepRawInput) => NativeVapStepRawOutput;
  refreshOnnxAsync?: () => Promise<boolean>;
  reset: () => void;
}

type NativeVapEngineCtor = new (
  speculativeThreshold?: number,
  backchannelThreshold?: number,
  onnxModelPath?: string
) => NativeVapEngineLike;

export interface VapProjectionOptions {
  readonly speculativeThreshold?: number;
  readonly backchannelThreshold?: number;
  readonly onnxModelPath?: string;
  readonly ctor?: NativeVapEngineCtor | null;
}

function loadNativeVapCtor(): NativeVapEngineCtor | null {
  try {
    const mod = require('@ferni/perf') as { NativeVapEngine?: NativeVapEngineCtor };
    return typeof mod.NativeVapEngine === 'function' ? mod.NativeVapEngine : null;
  } catch (error) {
    log.debug({ error: String(error) }, 'NativeVapEngine unavailable');
    return null;
  }
}

export class RustVapProjectionSession {
  private readonly engine: NativeVapEngineLike | null;
  private lastReport: VapProjectionReport | null = null;
  private stepCount = 0;
  private onnxRefreshInFlight = false;

  constructor(options: VapProjectionOptions = {}) {
    const Ctor = options.ctor !== undefined ? options.ctor : loadNativeVapCtor();
    const modelPath = options.onnxModelPath ?? (process.env.VAP_MODEL_PATH?.trim() || undefined);
    this.engine = Ctor
      ? new Ctor(
          options.speculativeThreshold ?? 0.6,
          options.backchannelThreshold ?? 0.38,
          modelPath
        )
      : null;
  }

  get isNativeActive(): boolean {
    return this.engine !== null;
  }

  step20ms(signal: VapStepSignal): VapProjectionReport {
    if (!this.engine) {
      const fallback: VapProjectionReport = {
        pNowCaller: signal.callerActivity >= 0.45 ? 0.8 : 0.2,
        pFutureCaller: 0.5,
        pShift: 0,
        pHold: 0.5,
        pBackchannel: 0,
        pInterrupt: 0,
        speculativeTrigger: false,
        backchannelTrigger: false,
        entropy: 5.54,
        usingOnnx: false,
        usingNativeVap: false,
      };
      this.lastReport = fallback;
      return fallback;
    }

    const rawInput: NativeVapStepRawInput = {
      callerActivity: signal.callerActivity,
      agentActivity: signal.agentActivity,
      terminalF0SlopeHzPerS: signal.terminalF0SlopeHzPerS,
      energyTrendDbPerS: signal.energyTrendDbPerS,
      finalSyllableLengthening: signal.finalSyllableLengthening,
      hasTrailingInhale: signal.hasTrailingInhale,
      headGestureThinking: signal.headGestureThinking,
      headGestureShake: signal.headGestureShake,
    };
    // Prefer non-blocking fast step (~0.02 ms) + 10 Hz background ONNX refresh on libuv worker pool.
    const r =
      typeof this.engine.step20MsFast === 'function'
        ? this.engine.step20MsFast(rawInput)
        : this.engine.step20Ms(rawInput);
    this.stepCount += 1;
    if (
      typeof this.engine.refreshOnnxAsync === 'function' &&
      !this.onnxRefreshInFlight &&
      this.stepCount % 5 === 0
    ) {
      this.onnxRefreshInFlight = true;
      void this.engine
        .refreshOnnxAsync()
        .catch(() => false)
        .finally(() => {
          this.onnxRefreshInFlight = false;
        });
    }
    const report: VapProjectionReport = {
      pNowCaller: r.pNowCaller,
      pFutureCaller: r.pFutureCaller,
      pShift: r.pShift,
      pHold: r.pHold,
      pBackchannel: r.pBackchannel,
      pInterrupt: r.pInterrupt,
      speculativeTrigger: r.speculativeTrigger,
      backchannelTrigger: r.backchannelTrigger,
      entropy: r.entropy,
      usingOnnx: r.usingOnnx,
      usingNativeVap: true,
    };
    this.lastReport = report;
    return report;
  }

  getLatestProjection(): VapProjectionReport | null {
    return this.lastReport;
  }

  reset(): void {
    this.engine?.reset();
    this.lastReport = null;
    this.stepCount = 0;
  }
}
