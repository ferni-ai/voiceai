/**
 * Core Productivity Data Types.
 *
 * Domain data models for tasks, bills, routines, notes, habits, shopping,
 * medications, packages, travel, and the aggregate ProductivityData container.
 */

import type {
  EnhancedHabitData,
  HabitCoachProfileData,
  HabitStackData,
  WeeklyReflectionData,
} from './coaching-types.js';

export interface ProductivityData {
  userId: string;
  lastUpdated: Date;
  tasks: TaskData[];
  bills: BillData[];
  billPayments: BillPaymentData[];
  routines: RoutineData[];
  routineCompletions: RoutineCompletionData[];
  notes: NoteData[];
  journalEntries: JournalEntryData[];
  habits: HabitData[];
  habitLogs: HabitLogData[];
  shoppingLists: ShoppingListData[];
  medications: MedicationData[];
  doseLogs: DoseLogData[];
  packages: PackageData[];
  savedTrips: TripData[];
  flightSearches: FlightSearchData[];
  hotelSearches: HotelSearchData[];
  enhancedHabits: EnhancedHabitData[];
  habitStacks: HabitStackData[];
  habitCoachProfile: HabitCoachProfileData | null;
  weeklyReflections: WeeklyReflectionData[];
  userPreferences?: Record<string, unknown>;
}

export interface TaskData {
  id: string;
  title: string;
  description?: string;
  category: string;
  priority: string;
  status: string;
  dueDate?: string;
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

export interface RoutineStepData {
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

export interface ShoppingItemData {
  id: string;
  name: string;
  quantity: number;
  unit?: string;
  category?: string;
  notes?: string;
  isChecked: boolean;
  addedAt: string;
}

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

export interface PackageEventData {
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
