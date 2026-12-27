export interface ExperimentListResponse {
  experiments: Array<{
    id: string;
    name: string;
    status: string;
    type: string;
    variants: number;
    winner?: string;
  }>;
}

export interface ExperimentSummaryResponse {
  total: number;
  running: number;
  paused: number;
  completed: number;
  byType: { ab: number; bandit: number; rollout: number };
}

export interface ExperimentErrorResponse {
  error?: string;
}

export interface ExperimentCreateResponse {
  experiment: { config: { id: string }; status: string };
}

export interface ExperimentDetailResponse {
  experiment: {
    config: {
      id: string;
      name: string;
      type: string;
      variants: Array<{ name: string; trafficPercent: number }>;
      primaryMetric: string;
      autoPromote?: boolean;
      autoRollback?: boolean;
    };
    status: string;
    createdAt: string | number;
    startedAt?: string | number;
    winner?: string;
  };
}

export interface ExperimentHealthResponse {
  health: {
    status: string;
    lastCheck: string | number;
    recommendations: string[];
    typeStatus: {
      ab?: { recommendation: string; pValue?: number };
      bandit?: { estimatedBest: string; bestConfidence: number };
      rollout?: { currentStage: string; percentage: number; confidence: number };
      sequential?: { decision: string; samplesUsed: number };
    };
  };
}

export interface ExperimentPromoteResponse {
  success: boolean;
  promotion: { winner?: string; reason?: string; blockingIssues: string[] };
}
