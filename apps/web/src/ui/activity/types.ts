export type ActionType = 'call' | 'text' | 'email' | 'calendar' | 'reminder';
export type ActionStatus = 'requested' | 'in_progress' | 'completed' | 'failed' | 'cancelled';

export interface FerniAction {
  id: string;
  userId: string;
  type: ActionType;
  status: ActionStatus;
  request: {
    description: string;
    target?: string;
    requestedAt: string;
    sessionId?: string;
  };
  execution?: {
    toolId: string;
    startedAt: string;
    completedAt?: string;
    success: boolean;
    resultSummary?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ActionsResponse {
  actions: FerniAction[];
  count: number;
}

export interface ActivityCssTokens {
  durNormal: string;
  durFast: string;
  easeSpring: string;
  animPulse: string;
  cWarnSubtle: string;
  cWarn: string;
  fs1125: string;
  fs0875: string;
  fs075: string;
  fs08125: string;
}

export interface ActivityStreamHost {
  isVisible: () => boolean;
  onActionEvent: (type: string, action: FerniAction) => void;
  onNetworkStatusChange: (isOnline: boolean) => void;
  onReconnectLoad: () => Promise<void>;
  log: {
    debug: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
  };
}
