export interface TelemetryLimits {
  readonly maxActiveLoopStallMs: number;
  readonly minTurn2CacheHitRatio: number;
  readonly maxReplyDelayRegressionMs: number;
  readonly maxFalseStarts: number;
  readonly maxMarkupLeaks: number;
  readonly maxWorkerRssMb: number;
  readonly maxWorkerRecycles: number;
  readonly maxBcSteppedOnRate: number;
  readonly maxInterruptStopP50Ms: number;
  readonly minBackchannelSurvivalRate: number;
}

export interface VoiceTelemetryGateInput {
  readonly score?: Record<string, unknown> | null;
  readonly baselineScore?: Record<string, unknown> | null;
  readonly workerLog?: string;
  readonly limits?: Partial<TelemetryLimits>;
}

export interface VoiceTelemetryGateResult {
  readonly ok: boolean;
  readonly failures: string[];
  readonly checks: ReadonlyArray<{
    readonly name: string;
    readonly ok: boolean;
    readonly value: number | null;
    readonly threshold: string;
  }>;
  readonly summary: {
    readonly receiptsCount: number;
    readonly smartTurnOnnxDecisions: number;
    readonly minTurn2CacheHitRatio: number | null;
    readonly severeActiveLoopStalls: number;
    readonly peakWorkerRssMb: number | null;
    readonly workerRecycles: number;
    readonly replyDelayP50Ms: number | null;
    readonly interruptStopP50Ms: number | null;
    readonly compositeScore: number | null;
  };
}

export declare const TELEMETRY_LIMITS: TelemetryLimits;
export declare function parseWorkerTelemetryLog(rawLog: string): Record<string, unknown>;
export declare function evaluateVoiceTelemetryGate(
  input: VoiceTelemetryGateInput
): VoiceTelemetryGateResult;
export declare function formatTelemetryMarkdown(result: VoiceTelemetryGateResult): string;
