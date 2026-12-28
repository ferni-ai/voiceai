export interface TemporalPhysicsTrace {
  readonly turnTransitionGapsMs?: readonly number[];
  readonly bargeInYieldLatenciesMs?: readonly number[];
  readonly backchannelOverlaps?: ReadonlyArray<{ readonly survived: boolean }>;
  readonly interruptedReplies?: ReadonlyArray<{ readonly unspokenTailReferenced: boolean }>;
  readonly entrainmentSamples?: ReadonlyArray<{
    readonly callerPace: number;
    readonly agentPace: number;
    readonly callerEnergyDb?: number;
    readonly agentGainDb?: number;
  }>;
}

export interface TemporalPhysicsReport {
  readonly compositeScore: number | null;
  readonly turnTiming: {
    readonly count: number;
    readonly medianGapMs: number | null;
    readonly p90GapMs: number | null;
    readonly sweetSpotRate: number | null;
    readonly prematureCutoffRate: number | null;
    readonly awkwardPauseRate: number | null;
  };
  readonly duplexBargeIn: {
    readonly yieldCount: number;
    readonly medianYieldMs: number | null;
    readonly p90YieldMs: number | null;
    readonly backchannelCount: number;
    readonly backchannelSurvivalRate: number | null;
  };
  readonly boundaryTruthfulness: {
    readonly interruptedReplyCount: number;
    readonly unheardHallucinationRate: number | null;
  };
  readonly entrainment: {
    readonly sampleCount: number;
    readonly paceCorrelation: number | null;
    readonly loudnessCorrelation: number | null;
  };
}

export function scoreTemporalPhysics(trace?: TemporalPhysicsTrace): TemporalPhysicsReport;
