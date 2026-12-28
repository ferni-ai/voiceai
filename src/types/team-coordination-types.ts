/**
 * Pure Team Coordination Domain Types (L2 Shared Kernel)
 *
 * Extracted from L1 `services/stores/life-data-store.ts` so L3 handoff and
 * team-coordination modules depend on shared-kernel domain types rather than
 * platform persistence adapters.
 *
 * @module types/team-coordination-types
 */

export type TeamMember = 'jordan' | 'maya' | 'alex' | 'nayan-patel' | 'peter-john';

export interface TeamProject {
  id: string;
  name: string;
  type: 'milestone' | 'goal' | 'event' | 'purchase' | 'financial';
  leadTeamMember: TeamMember;
  supportingMembers: TeamMember[];
  status: 'planning' | 'in-progress' | 'review' | 'completed';
  context: Record<string, unknown>;
}

export interface SharedGoal {
  id: string;
  title: string;
  category: string;
  jordanMilestoneId?: string;
  jordanGoalId?: string;
  timeline?: string;
  financialTarget?: number;
  currentSavings?: number;
  mayaBudgetId?: string;
  alexCalendarId?: string;
  status: 'active' | 'on-track' | 'at-risk' | 'completed';
}

export interface SharedMilestone {
  id: string;
  name: string;
  jordanMilestoneId: string;
  targetDate?: Date;
  mayaBudgetId?: string;
  alexEventId?: string;
  teamNotes: string[];
}

export interface SharedBudget {
  id: string;
  name: string;
  totalBudget: number;
  allocated: Record<string, number>;
  spent: number;
  linkedMilestoneId?: string;
}

export interface TeamHandoff {
  id: string;
  fromMember: TeamMember;
  toMember: TeamMember;
  reason: string;
  context: Record<string, unknown>;
  timestamp: Date;
  acknowledged: boolean;
}

export interface TeamContext {
  id: string;
  userId: string;
  activeProject?: TeamProject;
  sharedGoals: SharedGoal[];
  sharedMilestones: SharedMilestone[];
  sharedBudgets: SharedBudget[];
  pendingHandoffs: TeamHandoff[];
  completedHandoffs: TeamHandoff[];
  createdAt: Date;
  updatedAt: Date;
}
