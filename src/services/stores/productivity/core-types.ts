/**
 * Productivity Core Data Types
 *
 * Aggregate ProductivityData container plus types for tasks, bills, routines,
 * notes, journals, habits, and shopping lists.
 *
 * @module services/stores/productivity/core-types
 */

import type {
  DoseLogData,
  EnhancedHabitData,
  FlightSearchData,
  HabitCoachProfileData,
  HabitStackData,
  HotelSearchData,
  MedicationData,
  PackageData,
  TripData,
  WeeklyReflectionData,
} from './wellness-and-coaching-types.js';

export interface ProductivityData {
  userId: string;
  lastUpdated: Date;

  // Tasks / To-Do
  tasks: TaskData[];

  // Bills
  bills: BillData[];
  billPayments: BillPaymentData[];

  // Routines
  routines: RoutineData[];
  routineCompletions: RoutineCompletionData[];

  // Notes & Journaling
  notes: NoteData[];
  journalEntries: JournalEntryData[];

  // Habits
  habits: HabitData[];
  habitLogs: HabitLogData[];

  // Shopping
  shoppingLists: ShoppingListData[];

  // Medications
  medications: MedicationData[];
  doseLogs: DoseLogData[];

  // Packages
  packages: PackageData[];

  // Travel
  savedTrips: TripData[];
  flightSearches: FlightSearchData[];
  hotelSearches: HotelSearchData[];

  // Habit Coaching (Maya's enhanced habits)
  enhancedHabits: EnhancedHabitData[];
  habitStacks: HabitStackData[];
  habitCoachProfile: HabitCoachProfileData | null;
  weeklyReflections: WeeklyReflectionData[];

  // Generic user preferences (for flexible tool storage)
  userPreferences?: Record<string, unknown>;
}

export interface TaskData {
  id: string;
  title: string;
  description?: string;
  category: string;
  priority: string;
  status: string;
  dueDate?: string; // ISO string
  dueTime?: string;
  reminderMinutesBefore?: number;
  isRecurring: boolean;
  recurrencePattern?: string;
  recurrenceEndDate?: string;
  parentTaskId?: string;
  tags: string[];
  notes?: string;
  linkedGoalId?: string;
  completedAt?: string;
  completionNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BillData {
  id: string;
  name: string;
  payee: string;
  category: string;
  amount: number;
  frequency: string;
  dueDay: number;
  nextDueDate: string;
  reminderDaysBefore: number;
  isAutoPay: boolean;
  autopaySource?: string;
  accountNumber?: string;
  website?: string;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BillPaymentData {
  id: string;
  billId: string;
  amount: number;
  paidDate: string;
  dueDate: string;
  status: string;
  confirmationNumber?: string;
  notes?: string;
}

export interface RoutineData {
  id: string;
  name: string;
  type: string;
  steps: RoutineStepData[];
  totalDuration: number;
  targetTime?: string;
  reminderEnabled: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface RoutineStepData {
  id: string;
  title: string;
  duration: number;
  description?: string;
  isOptional: boolean;
  order: number;
}

export interface RoutineCompletionData {
  id: string;
  routineId: string;
  date: string;
  completedSteps: string[];
  totalSteps: number;
  completionPercent: number;
  duration: number;
  notes?: string;
}

export interface NoteData {
  id: string;
  type: string;
  content: string;
  title?: string;
  tags: string[];
  mood?: number;
  linkedDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface JournalEntryData {
  id: string;
  date: string;
  gratitudes: string[];
  highlight?: string;
  challenge?: string;
  learnings?: string;
  tomorrowIntention?: string;
  mood: number;
  notes?: string;
  createdAt: string;
}

export interface HabitData {
  id: string;
  name: string;
  description?: string;
  category: string;
  frequency: string;
  customDays?: number[];
  targetPerDay: number;
  reminderTime?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HabitLogData {
  id: string;
  habitId: string;
  date: string;
  completed: boolean;
  count: number;
  notes?: string;
}

export interface ShoppingListData {
  id: string;
  name: string;
  type: string;
  items: ShoppingItemData[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ShoppingItemData {
  id: string;
  name: string;
  quantity: number;
  unit?: string;
  category?: string;
  notes?: string;
  isChecked: boolean;
  addedAt: string;
}
