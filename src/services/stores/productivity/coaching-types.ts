/**
 * Habit Coaching Data Types (Maya's enhanced coaching system).
 */

export interface EnhancedHabitData {
  id: string;
  name: string;
  description?: string;
  domain: string;
  subdomain?: string;
  currentLevel: number;
  targetLevel: number;
  levelStartDate: string;
  levelHistory: Array<{ level: number; achievedAt: string }>;
  habitLoop: {
    cue: { type: string; description: string; specificity: string };
    routine: { behavior: string; duration: number; difficulty: string };
    reward: { intrinsic: string; extrinsic?: string; celebration: string };
  };
  stackedOnto?: string;
  isAnchorFor?: string[];
  isKeystone: boolean;
  keystoneScore?: number;
  cascadeEffects?: string[];
  frequency: string;
  customDays?: number[];
  targetPerDay: number;
  currentStreak: number;
  longestStreak: number;
  totalCompletions: number;
  successRate: number;
  reminderTime?: string;
  bestPerformanceTime?: string;
  isActive: boolean;
  isPaused: boolean;
  pauseReason?: string;
  createdAt: string;
  updatedAt: string;
  tags: string[];
  notes?: string;
}

export interface HabitStackData {
  id: string;
  name: string;
  description: string;
  anchorHabit: string;
  newHabits: string[];
  totalDuration: number;
  bestTimeOfDay: string;
}

export interface HabitCoachProfileData {
  lifeStage: string;
  domainPriorities: string[];
  keystoneHabits: string[];
  currentFocus: {
    domain: string;
    goal: string;
    startDate: string;
    habits: string[];
  } | null;
  assessmentHistory: Array<{
    date: string;
    domains: Record<string, number>;
    notes: string;
  }>;
}

export interface WeeklyReflectionData {
  id: string;
  date: string;
  wins: string[];
  challenges: string[];
  insights: string[];
  adjustments: string[];
}
