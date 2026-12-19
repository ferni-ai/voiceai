import type { CustomAgent } from '../../services/custom-agent.service.js';

export interface TaskTemplate {
  id: string;
  name: string;
  description: string;
  icon: string;
  prompt: string;
}

export interface DomainExpertise {
  name: string;
  description: string;
}

export interface ProfessionalTasksCssTokens {
  cBackdrop: string;
  cBgElevated: string;
  cBorderSubtle: string;
  shadowModal: string;
  fs070: string;
  fs080: string;
  fs085: string;
  fs090: string;
  fs100: string;
  fs125: string;
}

export interface ProfessionalTasksActionContext {
  getAgent: () => CustomAgent | null;
  onClose: () => void;
  onReload: (agentId: string) => Promise<void>;
  log: {
    debug: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
  };
}
