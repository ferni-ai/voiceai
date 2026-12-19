/**
 * In-Memory User-Scoped Collection Registry for ProductivityStore.
 *
 * Encapsulates generic user-scoped Map operations, hydration, collection,
 * and GDPR user-data purging without repeating loops per entity type.
 */

import type {
  BillData,
  BillPaymentData,
  DoseLogData,
  HabitData,
  HabitLogData,
  JournalEntryData,
  MedicationData,
  NoteData,
  PackageData,
  ProductivityData,
  RoutineCompletionData,
  RoutineData,
  ShoppingListData,
  TaskData,
  TripData,
} from './core-types.js';
import type {
  EnhancedHabitData,
  HabitCoachProfileData,
  HabitStackData,
  WeeklyReflectionData,
} from './coaching-types.js';

type UserScoped<T> = T & { userId?: string };

export class ProductivityMemoryMaps {
  readonly taskMemory = new Map<string, UserScoped<TaskData>>();
  readonly billMemory = new Map<string, UserScoped<BillData>>();
  readonly billPaymentMemory = new Map<string, UserScoped<BillPaymentData>>();
  readonly routineMemory = new Map<string, UserScoped<RoutineData>>();
  readonly routineCompletionMemory = new Map<string, UserScoped<RoutineCompletionData>>();
  readonly noteMemory = new Map<string, UserScoped<NoteData>>();
  readonly journalMemory = new Map<string, UserScoped<JournalEntryData>>();
  readonly habitMemory = new Map<string, UserScoped<HabitData>>();
  readonly habitLogMemory = new Map<string, UserScoped<HabitLogData>>();
  readonly shoppingListMemory = new Map<string, UserScoped<ShoppingListData>>();
  readonly medicationMemory = new Map<string, UserScoped<MedicationData>>();
  readonly doseLogMemory = new Map<string, UserScoped<DoseLogData>>();
  readonly packageMemory = new Map<string, UserScoped<PackageData>>();
  readonly tripMemory = new Map<string, UserScoped<TripData>>();
  readonly enhancedHabitMemory = new Map<string, UserScoped<EnhancedHabitData>>();
  readonly habitStackMemory = new Map<string, UserScoped<HabitStackData>>();
  readonly habitCoachProfileMemory = new Map<string, UserScoped<HabitCoachProfileData>>();
  readonly weeklyReflectionMemory = new Map<string, UserScoped<WeeklyReflectionData>>();
  readonly userPreferencesMemory = new Map<string, unknown>();

  setItem<T extends { id: string }>(
    map: Map<string, UserScoped<T>>,
    userId: string,
    item: T
  ): void {
    map.set(item.id, { ...item, userId });
  }

  filterByUser<T>(map: Map<string, UserScoped<T>>, userId: string): T[] {
    return Array.from(map.values()).filter((item) => item.userId === userId);
  }

  deleteItem<T>(map: Map<string, UserScoped<T>>, itemId: string): string | undefined {
    const existing = map.get(itemId);
    if (!existing) return undefined;
    map.delete(itemId);
    return existing.userId;
  }

  getAllPreferences(userId: string): Record<string, unknown> {
    const prefix = `${userId}:`;
    const prefs: Record<string, unknown> = {};
    for (const [key, value] of this.userPreferencesMemory.entries()) {
      if (key.startsWith(prefix)) {
        prefs[key.substring(prefix.length)] = value;
      }
    }
    return prefs;
  }

  clearUser(userId: string): void {
    const entityMaps: Array<Map<string, { userId?: string }>> = [
      this.taskMemory,
      this.billMemory,
      this.billPaymentMemory,
      this.routineMemory,
      this.routineCompletionMemory,
      this.noteMemory,
      this.journalMemory,
      this.habitMemory,
      this.habitLogMemory,
      this.shoppingListMemory,
      this.medicationMemory,
      this.doseLogMemory,
      this.packageMemory,
      this.tripMemory,
      this.enhancedHabitMemory,
      this.habitStackMemory,
      this.habitCoachProfileMemory,
      this.weeklyReflectionMemory,
    ];
    for (const map of entityMaps) {
      for (const [id, entry] of map.entries()) {
        if (entry.userId === userId) {
          map.delete(id);
        }
      }
    }
    const prefix = `${userId}:`;
    for (const [key] of this.userPreferencesMemory.entries()) {
      if (key.startsWith(prefix)) {
        this.userPreferencesMemory.delete(key);
      }
    }
  }

  hydrateUser(userId: string, data: ProductivityData): void {
    this.hydrateList(this.taskMemory, userId, data.tasks);
    this.hydrateList(this.billMemory, userId, data.bills);
    this.hydrateList(this.billPaymentMemory, userId, data.billPayments);
    this.hydrateList(this.routineMemory, userId, data.routines);
    this.hydrateList(this.routineCompletionMemory, userId, data.routineCompletions);
    this.hydrateList(this.noteMemory, userId, data.notes);
    this.hydrateList(this.journalMemory, userId, data.journalEntries);
    this.hydrateList(this.habitMemory, userId, data.habits);
    this.hydrateList(this.habitLogMemory, userId, data.habitLogs);
    this.hydrateList(this.shoppingListMemory, userId, data.shoppingLists);
    this.hydrateList(this.medicationMemory, userId, data.medications);
    this.hydrateList(this.doseLogMemory, userId, data.doseLogs);
    this.hydrateList(this.packageMemory, userId, data.packages);
    this.hydrateList(this.tripMemory, userId, data.savedTrips);
    this.hydrateList(this.enhancedHabitMemory, userId, data.enhancedHabits);
    this.hydrateList(this.habitStackMemory, userId, data.habitStacks);
    if (data.habitCoachProfile) {
      this.habitCoachProfileMemory.set(userId, data.habitCoachProfile);
    }
    this.hydrateList(this.weeklyReflectionMemory, userId, data.weeklyReflections);
    if (data.userPreferences) {
      for (const [key, value] of Object.entries(data.userPreferences)) {
        this.userPreferencesMemory.set(`${userId}:${key}`, value);
      }
    }
  }

  collectUser(userId: string): ProductivityData {
    return {
      userId,
      lastUpdated: new Date(),
      tasks: this.filterByUser(this.taskMemory, userId),
      bills: this.filterByUser(this.billMemory, userId),
      billPayments: this.filterByUser(this.billPaymentMemory, userId),
      routines: this.filterByUser(this.routineMemory, userId),
      routineCompletions: this.filterByUser(this.routineCompletionMemory, userId),
      notes: this.filterByUser(this.noteMemory, userId),
      journalEntries: this.filterByUser(this.journalMemory, userId),
      habits: this.filterByUser(this.habitMemory, userId),
      habitLogs: this.filterByUser(this.habitLogMemory, userId),
      shoppingLists: this.filterByUser(this.shoppingListMemory, userId),
      medications: this.filterByUser(this.medicationMemory, userId),
      doseLogs: this.filterByUser(this.doseLogMemory, userId),
      packages: this.filterByUser(this.packageMemory, userId),
      savedTrips: this.filterByUser(this.tripMemory, userId),
      flightSearches: [],
      hotelSearches: [],
      enhancedHabits: this.filterByUser(this.enhancedHabitMemory, userId),
      habitStacks: this.filterByUser(this.habitStackMemory, userId),
      habitCoachProfile: this.habitCoachProfileMemory.get(userId) ?? null,
      weeklyReflections: this.filterByUser(this.weeklyReflectionMemory, userId).sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      ),
      userPreferences: this.getAllPreferences(userId),
    };
  }

  private hydrateList<T extends { id: string }>(
    map: Map<string, UserScoped<T>>,
    userId: string,
    items: readonly T[] | undefined
  ): void {
    for (const item of items ?? []) {
      map.set(item.id, { ...item, userId });
    }
  }
}

export function createEmptyProductivityData(userId: string): ProductivityData {
  return {
    userId,
    lastUpdated: new Date(),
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
