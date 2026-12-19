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
} from './productivity/core-types.js';
import { ProductivityMemoryState } from './productivity/memory-collections.js';
import type {
  DoseLogData,
  EnhancedHabitData,
  HabitCoachProfileData,
  HabitStackData,
  MedicationData,
  PackageData,
  TripData,
  WeeklyReflectionData,
} from './productivity/wellness-and-coaching-types.js';

export type {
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
} from './productivity/core-types.js';
export type {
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
} from './productivity/wellness-and-coaching-types.js';

export type RoutineStepData = RoutineData['steps'][number];
export type ShoppingItemData = ShoppingListData['items'][number];
export type PackageEventData = PackageData['events'][number];

// ============================================================================
// PRODUCTIVITY STORE CLASS
// ============================================================================

class ProductivityStore {
  private store: MemoryStore | null = null;
  private cache = new Map<string, ProductivityData>();
  private dirtyUsers = new Set<string>();
  private saveDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Users whose stored data failed to read: never saved over until a later read succeeds. */
  private readFailed = new Set<string>();
  private readonly memory = new ProductivityMemoryState();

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
          this.memory.hydrate(userId, productivityData);
          this.cache.set(userId, productivityData);
          const tasks = productivityData.tasks?.length || 0;
          getLogger().debug({ userId, tasks }, 'Loaded productivity data');
          return productivityData;
        }
      } catch (error) {
        this.readFailed.add(userId);
        getLogger().warn({ error, userId }, 'Failed to load productivity data; not saving over it');
        return this.memory.createEmptyData(userId, new Date());
      }
    }
    const emptyData = this.memory.createEmptyData(userId, new Date());
    this.cache.set(userId, emptyData);
    return emptyData;
  }

  async saveUserData(userId: string): Promise<void> {
    if (this.readFailed.has(userId)) await this.loadUserData(userId);
    if (this.readFailed.has(userId)) {
      getLogger().warn({ userId }, 'Productivity data read failed; not saving over it');
      return;
    }
    const data = this.memory.collectUserData(userId, new Date());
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
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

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

  // Tasks
  setTask(userId: string, task: TaskData): void {
    this.memory.tasks.set(userId, task);
    this.markDirty(userId);
  }

  getTask(taskId: string): TaskData | undefined {
    return this.memory.tasks.get(taskId);
  }

  getUserTasks(userId: string): TaskData[] {
    return this.memory.tasks.getForUser(userId);
  }

  deleteTask(taskId: string): void {
    const ownerId = this.memory.tasks.delete(taskId);
    if (ownerId !== undefined) this.markDirty(ownerId);
  }

  // Bills
  setBill(userId: string, bill: BillData): void {
    this.memory.bills.set(userId, bill);
    this.markDirty(userId);
  }

  getBill(billId: string): BillData | undefined {
    return this.memory.bills.get(billId);
  }

  getUserBills(userId: string): BillData[] {
    return this.memory.bills.getForUser(userId);
  }

  setBillPayment(userId: string, payment: BillPaymentData): void {
    this.memory.billPayments.set(userId, payment);
    this.markDirty(userId);
  }

  getUserBillPayments(userId: string): BillPaymentData[] {
    return this.memory.billPayments.getForUser(userId);
  }

  // Habits
  setHabit(userId: string, habit: HabitData): void {
    this.memory.habits.set(userId, habit);
    this.markDirty(userId);
  }

  getHabit(habitId: string): HabitData | undefined {
    return this.memory.habits.get(habitId);
  }

  getUserHabits(userId: string): HabitData[] {
    return this.memory.habits.getForUser(userId);
  }

  setHabitLog(userId: string, logEntry: HabitLogData): void {
    this.memory.habitLogs.set(userId, logEntry);
    this.markDirty(userId);
  }

  getUserHabitLogs(userId: string): HabitLogData[] {
    return this.memory.habitLogs.getForUser(userId);
  }

  // Medications
  setMedication(userId: string, med: MedicationData): void {
    this.memory.medications.set(userId, med);
    this.markDirty(userId);
  }

  getMedication(medId: string): MedicationData | undefined {
    return this.memory.medications.get(medId);
  }

  getUserMedications(userId: string): MedicationData[] {
    return this.memory.medications.getForUser(userId);
  }

  setDoseLog(userId: string, logEntry: DoseLogData): void {
    this.memory.doseLogs.set(userId, logEntry);
    this.markDirty(userId);
  }

  getUserDoseLogs(userId: string): DoseLogData[] {
    return this.memory.doseLogs.getForUser(userId);
  }

  // Notes & Journals
  setNote(userId: string, note: NoteData): void {
    this.memory.notes.set(userId, note);
    this.markDirty(userId);
  }

  getUserNotes(userId: string): NoteData[] {
    return this.memory.notes.getForUser(userId);
  }

  setJournalEntry(userId: string, entry: JournalEntryData): void {
    this.memory.journals.set(userId, entry);
    this.markDirty(userId);
  }

  getUserJournalEntries(userId: string): JournalEntryData[] {
    return this.memory.journals.getForUser(userId);
  }

  getUserJournals(userId: string): JournalEntryData[] {
    return this.getUserJournalEntries(userId);
  }

  setJournal(userId: string, entry: JournalEntryData): void {
    this.setJournalEntry(userId, entry);
  }

  // Routines
  setRoutine(userId: string, routine: RoutineData): void {
    this.memory.routines.set(userId, routine);
    this.markDirty(userId);
  }

  getUserRoutines(userId: string): RoutineData[] {
    return this.memory.routines.getForUser(userId);
  }

  setRoutineCompletion(userId: string, completion: RoutineCompletionData): void {
    this.memory.routineCompletions.set(userId, completion);
    this.markDirty(userId);
  }

  // Shopping, Packages & Trips
  setShoppingList(userId: string, list: ShoppingListData): void {
    this.memory.shoppingLists.set(userId, list);
    this.markDirty(userId);
  }

  getUserShoppingLists(userId: string): ShoppingListData[] {
    return this.memory.shoppingLists.getForUser(userId);
  }

  setPackage(userId: string, pkg: PackageData): void {
    this.memory.packages.set(userId, pkg);
    this.markDirty(userId);
  }

  getUserPackages(userId: string): PackageData[] {
    return this.memory.packages.getForUser(userId);
  }

  setTrip(userId: string, trip: TripData): void {
    this.memory.trips.set(userId, trip);
    this.markDirty(userId);
  }

  getUserTrips(userId: string): TripData[] {
    return this.memory.trips.getForUser(userId);
  }

  // Full Data Access & Deletion
  getFullUserData(userId: string): ProductivityData {
    return this.memory.collectUserData(userId, new Date());
  }

  async clearUserData(userId: string): Promise<void> {
    this.memory.clearUser(userId);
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

  // Habit Coaching (Maya)
  setEnhancedHabit(userId: string, habit: EnhancedHabitData): void {
    this.memory.enhancedHabits.set(userId, habit);
    this.markDirty(userId);
  }

  getEnhancedHabit(habitId: string): EnhancedHabitData | undefined {
    return this.memory.enhancedHabits.get(habitId);
  }

  getUserEnhancedHabits(userId: string): EnhancedHabitData[] {
    return this.memory.enhancedHabits.getForUser(userId);
  }

  deleteEnhancedHabit(habitId: string): boolean {
    const ownerId = this.memory.enhancedHabits.delete(habitId);
    if (ownerId === undefined) return false;
    this.markDirty(ownerId);
    return true;
  }

  setHabitStack(userId: string, stack: HabitStackData): void {
    this.memory.habitStacks.set(userId, stack);
    this.markDirty(userId);
  }

  getHabitStack(stackId: string): HabitStackData | undefined {
    return this.memory.habitStacks.get(stackId);
  }

  getUserHabitStacks(userId: string): HabitStackData[] {
    return this.memory.habitStacks.getForUser(userId);
  }

  setHabitCoachProfile(userId: string, profile: HabitCoachProfileData): void {
    this.memory.habitCoachProfiles.set(userId, profile);
    this.markDirty(userId);
  }

  getHabitCoachProfile(userId: string): HabitCoachProfileData | null {
    return this.memory.habitCoachProfiles.get(userId) || null;
  }

  addWeeklyReflection(userId: string, reflection: WeeklyReflectionData): void {
    this.memory.weeklyReflections.set(userId, reflection);
    this.markDirty(userId);
  }

  getUserWeeklyReflections(userId: string): WeeklyReflectionData[] {
    return this.memory.getUserWeeklyReflections(userId);
  }

  // Generic User Preferences
  setUserPreference(userId: string, key: string, value: unknown): void {
    this.memory.userPreferences.set(`${userId}:${key}`, value);
    this.markDirty(userId);
  }

  getUserPreference(userId: string, key: string): unknown {
    return this.memory.userPreferences.get(`${userId}:${key}`);
  }

  getAllUserPreferences(userId: string): Record<string, unknown> {
    return this.memory.getAllUserPreferences(userId);
  }
}

// ============================================================================
// SINGLETON
// ============================================================================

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
  if (productivityStoreInstance) {
    await productivityStoreInstance.flushAll();
    productivityStoreInstance = null;
  }
}

export default ProductivityStore;
