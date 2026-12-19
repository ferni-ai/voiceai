/**
 * Productivity Data Store
 *
 * Persistent storage for all daily productivity tools:
 * - Tasks, Bills, Routines, Notes, Habits
 * - Shopping, Medications, Packages, Travel
 *
 * Integrates with existing Firestore infrastructure and user profiles.
 * All data is user-scoped and persists across sessions.
 */

import { getProfileStore, type MemoryStore } from '../../memory/profile-store.js';
import type { UserProfile } from '../../types/user-profile.js';
import { getLogger } from '../../utils/safe-logger.js';
import { ProductivityMemoryMaps, createEmptyProductivityData } from './productivity/memory-maps.js';
import type {
  BillData,
  BillPaymentData,
  DoseLogData,
  FlightSearchData,
  HabitData,
  HabitLogData,
  HotelSearchData,
  JournalEntryData,
  MedicationData,
  NoteData,
  PackageData,
  PackageEventData,
  ProductivityData,
  RoutineCompletionData,
  RoutineData,
  RoutineStepData,
  ShoppingItemData,
  ShoppingListData,
  TaskData,
  TripData,
} from './productivity/core-types.js';
import type {
  EnhancedHabitData,
  HabitCoachProfileData,
  HabitStackData,
  WeeklyReflectionData,
} from './productivity/coaching-types.js';

export type {
  BillData,
  BillPaymentData,
  DoseLogData,
  EnhancedHabitData,
  FlightSearchData,
  HabitCoachProfileData,
  HabitData,
  HabitLogData,
  HabitStackData,
  HotelSearchData,
  JournalEntryData,
  MedicationData,
  NoteData,
  PackageData,
  PackageEventData,
  ProductivityData,
  RoutineCompletionData,
  RoutineData,
  RoutineStepData,
  ShoppingItemData,
  ShoppingListData,
  TaskData,
  TripData,
  WeeklyReflectionData,
};

class ProductivityStore {
  private store: MemoryStore | null = null;
  private cache = new Map<string, ProductivityData>();
  private dirtyUsers = new Set<string>();
  private saveDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Users whose stored data failed to read: never saved over until a later read succeeds. */
  private readFailed = new Set<string>();
  private maps = new ProductivityMemoryMaps();

  async initialize(): Promise<void> {
    try {
      this.store = await getProfileStore();
      await this.store.initialize();
      getLogger().info('📦 Productivity store initialized');
    } catch (error) {
      getLogger().warn({ error }, 'Productivity store initialization failed - using memory only');
    }
  }

  /**
   * A read error is not a new user: nothing is cached and the user is marked in readFailed, so
   * saves hold back until a later load reads the stored data. A missing profile loads as empty.
   */
  async loadUserData(userId: string): Promise<ProductivityData> {
    const cached = this.cache.get(userId);
    if (cached) return cached;
    if (this.store) {
      try {
        const profile = await this.store.getProfileStrict(userId);
        this.readFailed.delete(userId);
        const { productivityData } = (profile ?? {}) as { productivityData?: ProductivityData };
        if (productivityData) {
          this.maps.hydrateUser(userId, productivityData);
          this.cache.set(userId, productivityData);
          const tasks = productivityData.tasks?.length || 0;
          getLogger().debug({ userId, tasks }, 'Loaded productivity data');
          return productivityData;
        }
      } catch (error) {
        this.readFailed.add(userId);
        getLogger().warn({ error, userId }, 'Failed to load productivity data; not saving over it');
        return createEmptyProductivityData(userId);
      }
    }
    const emptyData = createEmptyProductivityData(userId);
    this.cache.set(userId, emptyData);
    return emptyData;
  }

  async saveUserData(userId: string): Promise<void> {
    if (this.readFailed.has(userId)) await this.loadUserData(userId);
    if (this.readFailed.has(userId)) {
      getLogger().warn({ userId }, 'Productivity data read failed; not saving over it');
      return;
    }
    const data = this.maps.collectUser(userId);
    data.lastUpdated = new Date();
    this.cache.set(userId, data);

    if (this.store) {
      try {
        const profile = await this.store.getProfile(userId);
        if (profile) {
          (profile as UserProfile & { productivityData?: ProductivityData }).productivityData =
            data;
          await this.store.saveProfile(profile);
          getLogger().debug({ userId }, 'Saved productivity data');
        }
      } catch (error) {
        getLogger().warn({ error, userId }, 'Failed to save productivity data');
      }
    }
    this.dirtyUsers.delete(userId);
  }

  markDirty(userId: string): void {
    this.dirtyUsers.add(userId);
    const existingTimer = this.saveDebounceTimers.get(userId);
    if (existingTimer) clearTimeout(existingTimer);

    const timer = setTimeout(() => {
      void this.saveUserData(userId);
      this.saveDebounceTimers.delete(userId);
    }, 5000);
    this.saveDebounceTimers.set(userId, timer);
  }

  async flushAll(): Promise<void> {
    for (const timer of this.saveDebounceTimers.values()) {
      clearTimeout(timer);
    }
    this.saveDebounceTimers.clear();
    const savePromises = Array.from(this.dirtyUsers).map(async (userId) =>
      this.saveUserData(userId)
    );
    await Promise.all(savePromises);
    getLogger().info({ count: this.dirtyUsers.size }, 'Flushed all productivity data');
  }

  setTask(userId: string, task: TaskData): void {
    this.maps.setItem(this.maps.taskMemory, userId, task);
    this.markDirty(userId);
  }

  getTask(taskId: string): TaskData | undefined {
    return this.maps.taskMemory.get(taskId);
  }

  getUserTasks(userId: string): TaskData[] {
    return this.maps.filterByUser(this.maps.taskMemory, userId);
  }

  deleteTask(taskId: string): void {
    const userId = this.maps.deleteItem(this.maps.taskMemory, taskId);
    if (userId) this.markDirty(userId);
  }

  setBill(userId: string, bill: BillData): void {
    this.maps.setItem(this.maps.billMemory, userId, bill);
    this.markDirty(userId);
  }

  getBill(billId: string): BillData | undefined {
    return this.maps.billMemory.get(billId);
  }

  getUserBills(userId: string): BillData[] {
    return this.maps.filterByUser(this.maps.billMemory, userId);
  }

  setBillPayment(userId: string, payment: BillPaymentData): void {
    this.maps.setItem(this.maps.billPaymentMemory, userId, payment);
    this.markDirty(userId);
  }

  getUserBillPayments(userId: string): BillPaymentData[] {
    return this.maps.filterByUser(this.maps.billPaymentMemory, userId);
  }

  setHabit(userId: string, habit: HabitData): void {
    this.maps.setItem(this.maps.habitMemory, userId, habit);
    this.markDirty(userId);
  }

  getHabit(habitId: string): HabitData | undefined {
    return this.maps.habitMemory.get(habitId);
  }

  getUserHabits(userId: string): HabitData[] {
    return this.maps.filterByUser(this.maps.habitMemory, userId);
  }

  setHabitLog(userId: string, logEntry: HabitLogData): void {
    this.maps.setItem(this.maps.habitLogMemory, userId, logEntry);
    this.markDirty(userId);
  }

  getUserHabitLogs(userId: string): HabitLogData[] {
    return this.maps.filterByUser(this.maps.habitLogMemory, userId);
  }

  setMedication(userId: string, med: MedicationData): void {
    this.maps.setItem(this.maps.medicationMemory, userId, med);
    this.markDirty(userId);
  }

  getMedication(medId: string): MedicationData | undefined {
    return this.maps.medicationMemory.get(medId);
  }

  getUserMedications(userId: string): MedicationData[] {
    return this.maps.filterByUser(this.maps.medicationMemory, userId);
  }

  setDoseLog(userId: string, logEntry: DoseLogData): void {
    this.maps.setItem(this.maps.doseLogMemory, userId, logEntry);
    this.markDirty(userId);
  }

  getUserDoseLogs(userId: string): DoseLogData[] {
    return this.maps.filterByUser(this.maps.doseLogMemory, userId);
  }

  setNote(userId: string, note: NoteData): void {
    this.maps.setItem(this.maps.noteMemory, userId, note);
    this.markDirty(userId);
  }

  getUserNotes(userId: string): NoteData[] {
    return this.maps.filterByUser(this.maps.noteMemory, userId);
  }

  setJournalEntry(userId: string, entry: JournalEntryData): void {
    this.maps.setItem(this.maps.journalMemory, userId, entry);
    this.markDirty(userId);
  }

  getUserJournalEntries(userId: string): JournalEntryData[] {
    return this.maps.filterByUser(this.maps.journalMemory, userId);
  }

  getUserJournals(userId: string): JournalEntryData[] {
    return this.getUserJournalEntries(userId);
  }

  setJournal(userId: string, entry: JournalEntryData): void {
    this.setJournalEntry(userId, entry);
  }

  setRoutine(userId: string, routine: RoutineData): void {
    this.maps.setItem(this.maps.routineMemory, userId, routine);
    this.markDirty(userId);
  }

  getUserRoutines(userId: string): RoutineData[] {
    return this.maps.filterByUser(this.maps.routineMemory, userId);
  }

  setRoutineCompletion(userId: string, completion: RoutineCompletionData): void {
    this.maps.setItem(this.maps.routineCompletionMemory, userId, completion);
    this.markDirty(userId);
  }

  setShoppingList(userId: string, list: ShoppingListData): void {
    this.maps.setItem(this.maps.shoppingListMemory, userId, list);
    this.markDirty(userId);
  }

  getUserShoppingLists(userId: string): ShoppingListData[] {
    return this.maps.filterByUser(this.maps.shoppingListMemory, userId);
  }

  setPackage(userId: string, pkg: PackageData): void {
    this.maps.setItem(this.maps.packageMemory, userId, pkg);
    this.markDirty(userId);
  }

  getUserPackages(userId: string): PackageData[] {
    return this.maps.filterByUser(this.maps.packageMemory, userId);
  }

  setTrip(userId: string, trip: TripData): void {
    this.maps.setItem(this.maps.tripMemory, userId, trip);
    this.markDirty(userId);
  }

  getUserTrips(userId: string): TripData[] {
    return this.maps.filterByUser(this.maps.tripMemory, userId);
  }

  getFullUserData(userId: string): ProductivityData {
    return this.maps.collectUser(userId);
  }

  async clearUserData(userId: string): Promise<void> {
    this.maps.clearUser(userId);
    this.cache.delete(userId);
    this.readFailed.delete(userId);

    if (this.store) {
      try {
        const profile = await this.store.getProfile(userId);
        if (profile) {
          (profile as { productivityData?: ProductivityData }).productivityData = undefined;
          await this.store.saveProfile(profile);
        }
      } catch (error) {
        getLogger().warn({ error, userId }, 'Failed to clear productivity data from persistence');
      }
    }
    getLogger().info({ userId }, '🗑️ Cleared all productivity data for user');
  }

  setEnhancedHabit(userId: string, habit: EnhancedHabitData): void {
    this.maps.setItem(this.maps.enhancedHabitMemory, userId, habit);
    this.markDirty(userId);
  }

  getEnhancedHabit(habitId: string): EnhancedHabitData | undefined {
    return this.maps.enhancedHabitMemory.get(habitId);
  }

  getUserEnhancedHabits(userId: string): EnhancedHabitData[] {
    return this.maps.filterByUser(this.maps.enhancedHabitMemory, userId);
  }

  deleteEnhancedHabit(habitId: string): boolean {
    const userId = this.maps.deleteItem(this.maps.enhancedHabitMemory, habitId);
    if (userId !== undefined) {
      if (userId) this.markDirty(userId);
      return true;
    }
    return false;
  }

  setHabitStack(userId: string, stack: HabitStackData): void {
    this.maps.setItem(this.maps.habitStackMemory, userId, stack);
    this.markDirty(userId);
  }

  getHabitStack(stackId: string): HabitStackData | undefined {
    return this.maps.habitStackMemory.get(stackId);
  }

  getUserHabitStacks(userId: string): HabitStackData[] {
    return this.maps.filterByUser(this.maps.habitStackMemory, userId);
  }

  setHabitCoachProfile(userId: string, profile: HabitCoachProfileData): void {
    this.maps.habitCoachProfileMemory.set(userId, profile);
    this.markDirty(userId);
  }

  getHabitCoachProfile(userId: string): HabitCoachProfileData | null {
    return this.maps.habitCoachProfileMemory.get(userId) ?? null;
  }

  addWeeklyReflection(userId: string, reflection: WeeklyReflectionData): void {
    this.maps.setItem(this.maps.weeklyReflectionMemory, userId, reflection);
    this.markDirty(userId);
  }

  getUserWeeklyReflections(userId: string): WeeklyReflectionData[] {
    return this.maps
      .filterByUser(this.maps.weeklyReflectionMemory, userId)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }

  setUserPreference(userId: string, key: string, value: unknown): void {
    this.maps.userPreferencesMemory.set(`${userId}:${key}`, value);
    this.markDirty(userId);
  }

  getUserPreference(userId: string, key: string): unknown {
    return this.maps.userPreferencesMemory.get(`${userId}:${key}`);
  }

  getAllUserPreferences(userId: string): Record<string, unknown> {
    return this.maps.getAllPreferences(userId);
  }
}

let productivityStoreInstance: ProductivityStore | null = null;

export function getProductivityStore(): ProductivityStore {
  if (!productivityStoreInstance) {
    productivityStoreInstance = new ProductivityStore();
  }
  return productivityStoreInstance;
}

export async function initializeProductivityStore(): Promise<ProductivityStore> {
  const store = getProductivityStore();
  await store.initialize();
  return store;
}

export async function shutdownProductivityStore(): Promise<void> {
  const instance = productivityStoreInstance;
  if (instance) {
    productivityStoreInstance = null;
    await instance.flushAll();
  }
}

export default ProductivityStore;
