/**
 * Productivity Wellness, Travel, and Habit Coaching Types
 *
 * Data types for medications, dose logs, package tracking, travel searches,
 * and Maya's enhanced habit coaching system.
 *
 * @module services/stores/productivity/wellness-and-coaching-types
 */

export interface MedicationData {
  id: string;
  name: string;
  dosage: string;
  frequency: string;
  scheduledTimes: string[];
  doseLabels: string[];
  instructions?: string;
  purpose?: string;
  prescriber?: string;
  pharmacy?: string;
  pillsRemaining?: number;
  refillAt?: number;
  lastRefillDate?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DoseLogData {
  id: string;
  medicationId: string;
  scheduledTime: string;
  takenAt?: string;
  skipped: boolean;
  notes?: string;
  date: string;
}

export interface PackageData {
  id: string;
  trackingNumber: string;
  carrier: string;
  description: string;
  sender?: string;
  status: string;
  expectedDelivery?: string;
  deliveredAt?: string;
  events: PackageEventData[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface PackageEventData {
  timestamp: string;
  status: string;
  location?: string;
  description: string;
}

export interface TripData {
  id: string;
  name: string;
  destination: string;
  startDate: string;
  endDate: string;
  totalBudget?: number;
  notes?: string;
  createdAt: string;
}

export interface FlightSearchData {
  id: string;
  origin: string;
  destination: string;
  departureDate: string;
  returnDate?: string;
  tripType: string;
  passengers: number;
  cabinClass: string;
  createdAt: string;
}

export interface HotelSearchData {
  id: string;
  destination: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  rooms: number;
  createdAt: string;
}

export interface EnhancedHabitData {
  id: string;
  name: string;
  description?: string;
  domain: string;
  subdomain?: string;

  // Glidepath
  currentLevel: number;
  targetLevel: number;
  levelStartDate: string;
  levelHistory: Array<{ level: number; achievedAt: string }>;

  // Habit loop
  habitLoop: {
    cue: { type: string; description: string; specificity: string };
    routine: { behavior: string; duration: number; difficulty: string };
    reward: { intrinsic: string; extrinsic?: string; celebration: string };
  };

  // Stacking
  stackedOnto?: string;
  isAnchorFor?: string[];

  // Keystone
  isKeystone: boolean;
  keystoneScore?: number;
  cascadeEffects?: string[];

  // Tracking
  frequency: string;
  customDays?: number[];
  targetPerDay: number;
  currentStreak: number;
  longestStreak: number;
  totalCompletions: number;
  successRate: number;

  // Timing
  reminderTime?: string;
  bestPerformanceTime?: string;

  // Status
  isActive: boolean;
  isPaused: boolean;
  pauseReason?: string;

  // Metadata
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
