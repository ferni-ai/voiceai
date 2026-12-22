export interface FlagPromotionInput {
  readonly flag: string;
  readonly currentStage: string;
  readonly soakHours: number;
  readonly telemetryGatePassed?: boolean;
  readonly releaseCheckExitCode?: number;
  readonly crisisMissed?: boolean;
  readonly sloBurnRate?: number;
}

export interface FlagPromotionDecision {
  readonly flag: string;
  readonly currentStage: string;
  readonly action: 'promote' | 'hold' | 'rollback';
  readonly nextStage: string;
  readonly reason: string;
}

export declare const PROMOTION_STAGES: readonly string[];
export declare function evaluateFlagPromotion(input: FlagPromotionInput): FlagPromotionDecision;
