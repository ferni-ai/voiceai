/**
 * Productivity In-Memory Collections
 *
 * Generic user-scoped record map and unified collection state used by
 * ProductivityStore for hydration, snapshotting, and per-user deletion.
 *
 * @module services/stores/productivity/memory-collections
 */

import type {
  BillData,
  BillPaymentData,
  HabitData,
  HabitLogData,
  JournalEntryData,
  NoteData,
  ProductivityData,
  RoutineCompletionData,
  RoutineData,
  ShoppingListData,
  TaskData,
} from './core-types.js';
import type {
  DoseLogData,
  EnhancedHabitData,
  HabitCoachProfileData,
  HabitStackData,
  MedicationData,
  PackageData,
  TripData,
  WeeklyReflectionData,
} from './wellness-and-coaching-types.js';

type ScopedRecord<T> = T & { userId: string };

class UserScopedCollection<T extends { id: string }> {
  private readonly records = new Map<string, ScopedRecord<T>>();

  set(userId: string, record: T): void {
    this.records.set(record.id, { ...record, userId });
  }

  get(id: string): T | undefined {
    return this.records.get(id);
  }

  getForUser(userId: string): T[] {
    const matches: T[] = [];
    for (const record of this.records.values()) {
      if (record.userId === userId) {
        matches.push(record);
      }
    }
    return matches;
  }

  delete(id: string): string | undefined {
    const existing = this.records.get(id);
    if (!existing) return undefined;
    this.records.delete(id);
    return existing.userId;
  }

  hydrate(userId: string, items?: T[]): void {
    if (!items) return;
    for (const item of items) {
      this.records.set(item.id, { ...item, userId });
    }
  }

  clearUser(userId: string): void {
    for (const [id, record] of this.records.entries()) {
      if (record.userId === userId) {
        this.records.delete(id);
      }
    }
  }
}

export class ProductivityMemoryState {
  readonly tasks = new UserScopedCollection<TaskData>();
  readonly bills = new UserScopedCollection<BillData>();
  readonly billPayments = new UserScopedCollection<BillPaymentData>();
  readonly routines = new UserScopedCollection<RoutineData>();
  readonly routineCompletions = new UserScopedCollection<RoutineCompletionData>();
  readonly notes = new UserScopedCollection<NoteData>();
  readonly journals = new UserScopedCollection<JournalEntryData>();
  readonly habits = new UserScopedCollection<HabitData>();
  readonly habitLogs = new UserScopedCollection<HabitLogData>();
  readonly shoppingLists = new UserScopedCollection<ShoppingListData>();
  readonly medications = new UserScopedCollection<MedicationData>();
  readonly doseLogs = new UserScopedCollection<DoseLogData>();
  readonly packages = new UserScopedCollection<PackageData>();
  readonly trips = new UserScopedCollection<TripData>();
  readonly enhancedHabits = new UserScopedCollection<EnhancedHabitData>();
  readonly habitStacks = new UserScopedCollection<HabitStackData>();
  readonly weeklyReflections = new UserScopedCollection<WeeklyReflectionData>();
  readonly habitCoachProfiles = new Map<string, HabitCoachProfileData>();
  readonly userPreferences = new Map<string, unknown>();

  private allCollections(): Array<{ clearUser: (userId: string) => void }> {
    return [
      this.tasks,
      this.bills,
      this.billPayments,
      this.routines,
      this.routineCompletions,
      this.notes,
      this.journals,
      this.habits,
      this.habitLogs,
      this.shoppingLists,
      this.medications,
      this.doseLogs,
      this.packages,
      this.trips,
      this.enhancedHabits,
      this.habitStacks,
      this.weeklyReflections,
    ];
  }

  createEmptyData(userId: string, now: Date): ProductivityData {
    return {
      userId,
      lastUpdated: now,
      tasks: [],
      bills: [],
      billPayments: [],
      routines: [],
      routineCompletions: [],
      notes: [],
      journalEntries: [],
      habits: [],
      habitLogs: [],
      shoppingLists: [],
      medications: [],
      doseLogs: [],
      packages: [],
      savedTrips: [],
      flightSearches: [],
      hotelSearches: [],
      enhancedHabits: [],
      habitStacks: [],
      habitCoachProfile: null,
      weeklyReflections: [],
    };
  }

  getAllUserPreferences(userId: string): Record<string, unknown> {
    const prefix = `${userId}:`;
    const prefs: Record<string, unknown> = {};
    for (const [key, value] of this.userPreferences.entries()) {
      if (key.startsWith(prefix)) {
        prefs[key.substring(prefix.length)] = value;
      }
    }
    return prefs;
  }

  getUserWeeklyReflections(userId: string): WeeklyReflectionData[] {
    return this.weeklyReflections
      .getForUser(userId)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }

  collectUserData(userId: string, now: Date): ProductivityData {
    return {
      userId,
      lastUpdated: now,
      tasks: this.tasks.getForUser(userId),
      bills: this.bills.getForUser(userId),
      billPayments: this.billPayments.getForUser(userId),
      routines: this.routines.getForUser(userId),
      routineCompletions: this.routineCompletions.getForUser(userId),
      notes: this.notes.getForUser(userId),
      journalEntries: this.journals.getForUser(userId),
      habits: this.habits.getForUser(userId),
      habitLogs: this.habitLogs.getForUser(userId),
      shoppingLists: this.shoppingLists.getForUser(userId),
      medications: this.medications.getForUser(userId),
      doseLogs: this.doseLogs.getForUser(userId),
      packages: this.packages.getForUser(userId),
      savedTrips: this.trips.getForUser(userId),
      flightSearches: [],
      hotelSearches: [],
      enhancedHabits: this.enhancedHabits.getForUser(userId),
      habitStacks: this.habitStacks.getForUser(userId),
      habitCoachProfile: this.habitCoachProfiles.get(userId) ?? null,
      weeklyReflections: this.getUserWeeklyReflections(userId),
      userPreferences: this.getAllUserPreferences(userId),
    };
  }

  hydrate(userId: string, data: ProductivityData): void {
    this.tasks.hydrate(userId, data.tasks);
    this.bills.hydrate(userId, data.bills);
    this.billPayments.hydrate(userId, data.billPayments);
    this.routines.hydrate(userId, data.routines);
    this.routineCompletions.hydrate(userId, data.routineCompletions);
    this.notes.hydrate(userId, data.notes);
    this.journals.hydrate(userId, data.journalEntries);
    this.habits.hydrate(userId, data.habits);
    this.habitLogs.hydrate(userId, data.habitLogs);
    this.shoppingLists.hydrate(userId, data.shoppingLists);
    this.medications.hydrate(userId, data.medications);
    this.doseLogs.hydrate(userId, data.doseLogs);
    this.packages.hydrate(userId, data.packages);
    this.trips.hydrate(userId, data.savedTrips);
    this.enhancedHabits.hydrate(userId, data.enhancedHabits);
    this.habitStacks.hydrate(userId, data.habitStacks);
    if (data.habitCoachProfile) {
      this.habitCoachProfiles.set(userId, data.habitCoachProfile);
    }
    this.weeklyReflections.hydrate(userId, data.weeklyReflections);

    if (data.userPreferences) {
      for (const [key, value] of Object.entries(data.userPreferences)) {
        this.userPreferences.set(`${userId}:${key}`, value);
      }
    }
  }

  clearUser(userId: string): void {
    for (const collection of this.allCollections()) {
      collection.clearUser(userId);
    }
    this.habitCoachProfiles.delete(userId);
    const prefix = `${userId}:`;
    for (const [key] of this.userPreferences.entries()) {
      if (key.startsWith(prefix)) {
        this.userPreferences.delete(key);
      }
    }
  }
}
