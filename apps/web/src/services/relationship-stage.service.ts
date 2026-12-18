/**
 * Relationship Stage Service
 *
 * Tracks the evolving relationship between the user and Ferni.
 * Provides dynamic, context-aware subtitles that grow over time.
 *
 * Philosophy: Ferni starts as a blank canvas - "I am what you make me" -
 * and evolves into "Your Life Coach" as the relationship deepens.
 */

// ============================================================================
// TYPES
// ============================================================================

import { apiPost } from '../utils/api-helpers.js';
import { getLocale, t } from '../i18n/index.js';
import { tp } from '../i18n/plural.js';
import { createLogger } from '../utils/logger.js';
import { fetchRelationshipFacts, type RelationshipFactsStatus } from './relationship-facts.js';

const log = createLogger('Relationship');

/** Relationship stages from first meeting to deep partnership */
export type RelationshipStage =
  | 'first-meeting' // Brand new - mysterious potential
  | 'getting-started' // First few conversations
  | 'building-trust' // Regular engagement beginning
  | 'established' // Solid relationship
  | 'deep-partnership'; // Long-term, meaningful bond

/** Engagement metrics that inform the relationship stage */
export interface EngagementMetrics {
  /** Total number of conversations/sessions */
  totalConversations: number;
  /** Days since first conversation */
  daysSinceFirstMeeting: number;
  /** Consecutive days of engagement */
  currentStreak: number;
  /** Longest streak ever achieved */
  longestStreak: number;
  /** Number of milestones celebrated */
  milestonesReached: number;
  /** Number of insights shared */
  insightsShared: number;
  /** Last conversation timestamp */
  lastConversation: number | null;
}

/** A meaningful moment in the relationship */
export interface RelationshipMemory {
  id: string;
  type: 'stage-up' | 'streak-milestone' | 'comeback' | 'first-conversation' | 'insight';
  title: string;
  description: string;
  timestamp: string;
  stage: RelationshipStage;
}

/** Event emitted when relationship stage changes */
export interface StageChangeEvent {
  previousStage: RelationshipStage;
  newStage: RelationshipStage;
  timestamp: string;
}

/** Stored relationship data */
interface RelationshipData {
  stage: RelationshipStage;
  firstMeetingDate: string;
  metrics: EngagementMetrics;
  memories: RelationshipMemory[];
  customSubtitle?: string; // User-set override
  lastUpdated: string;
}

// ============================================================================
// STAGE DEFINITIONS
// ============================================================================

/**
 * Stage thresholds - what it takes to advance.
 *
 * CAMEO UNLOCK SYSTEM: Thresholds increased to allow for natural,
 * contextual introductions. Ferni introduces team members when
 * relevant topics come up, making unlocks feel organic.
 *
 * Maya unlocks at 10 (not 2) so users know Ferni before meeting teammates.
 */
const STAGE_THRESHOLDS: Record<
  RelationshipStage,
  {
    minConversations: number;
    minDays: number;
    minStreak: number;
  }
> = {
  'first-meeting': { minConversations: 0, minDays: 0, minStreak: 0 },
  'getting-started': { minConversations: 10, minDays: 0, minStreak: 0 },
  'building-trust': { minConversations: 15, minDays: 5, minStreak: 3 },
  established: { minConversations: 30, minDays: 21, minStreak: 7 },
  'deep-partnership': { minConversations: 60, minDays: 45, minStreak: 14 },
};

/** i18n key segment for each stage (relationshipStages.<group>.<segment>). */
const STAGE_KEYS: Record<RelationshipStage, string> = {
  'first-meeting': 'firstMeeting',
  'getting-started': 'gettingStarted',
  'building-trust': 'buildingTrust',
  established: 'established',
  'deep-partnership': 'deepPartnership',
};

/** Resolve a numbered pool of text variants (<prefix>.option1..N) in the active locale. */
function variants(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => t(`${prefix}.option${i + 1}`));
}

/** Number of subtitle variants per stage, and per time-of-day period (see getTimePeriod) */
const STAGE_SUBTITLE_COUNT = 4;
const TIME_SUBTITLE_COUNTS: Record<string, number> = {
  earlyMorning: 2,
  morning: 2,
  afternoon: 1,
  evening: 2,
  lateNight: 2,
};

/** Streak celebration subtitle */
function streakSubtitle(days: number): string {
  const key = days >= 30 ? 'streakStrong' : days >= 7 ? 'streakWeek' : 'streakCounting';
  return t(`relationshipStages.subtitles.${key}`, { days });
}

/**
 * Human-readable stage names for developer tooling only (the dev panel).
 * User-facing UI must use getTranslatedStageName().
 */
export const STAGE_NAMES: Record<RelationshipStage, string> = {
  'first-meeting': 'New Friends',
  'getting-started': 'Getting Started',
  'building-trust': 'Building Trust',
  established: 'Trusted Guide',
  'deep-partnership': 'Life Partners',
};

/**
 * Get translated stage name
 */
export function getTranslatedStageName(stage: RelationshipStage): string {
  return t(`relationshipStages.names.${STAGE_KEYS[stage]}`);
}

/**
 * Get translated stage description
 */
export function getTranslatedStageDescription(stage: RelationshipStage): string {
  return t(`relationshipStages.descriptions.${STAGE_KEYS[stage]}`);
}

/**
 * Get translated stage tagline
 */
export function getTranslatedStageTagline(stage: RelationshipStage): string {
  return t(`relationshipStages.taglines.${STAGE_KEYS[stage]}`);
}

/** Friendly unlock message for each stage */
function getStageUnlockMessage(stage: RelationshipStage): string {
  return t(`relationshipStages.unlockMessages.${STAGE_KEYS[stage]}`);
}

/** Stage-up celebration message (nothing to celebrate when advancing TO first-meeting) */
function getStageUp(stage: RelationshipStage): { title: string; message: string } {
  if (stage === 'first-meeting') return { title: '', message: '' };
  const prefix = `relationshipStages.stageUp.${STAGE_KEYS[stage]}`;
  return { title: t(`${prefix}.title`), message: t(`${prefix}.message`) };
}

// ============================================================================
// STORAGE
// ============================================================================

const STORAGE_KEY = 'ferni_relationship';

function loadRelationshipData(): RelationshipData | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored) as RelationshipData;
    }
  } catch (e) {
    log.warn('Failed to load relationship data:', e);
  }
  return null;
}

function saveRelationshipData(data: RelationshipData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    log.warn('Failed to save relationship data:', e);
  }
}

function createInitialData(): RelationshipData {
  const now = new Date().toISOString();
  return {
    stage: 'first-meeting',
    firstMeetingDate: now,
    metrics: {
      totalConversations: 0,
      daysSinceFirstMeeting: 0,
      currentStreak: 0,
      longestStreak: 0,
      milestonesReached: 0,
      insightsShared: 0,
      lastConversation: null,
    },
    memories: [],
    lastUpdated: now,
  };
}

/** Generate a unique ID for memories */
function generateMemoryId(): string {
  return `mem_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

// ============================================================================
// CORE LOGIC
// ============================================================================

/**
 * Calculate the current relationship stage based on metrics
 */
function calculateStage(metrics: EngagementMetrics): RelationshipStage {
  const stages: RelationshipStage[] = [
    'deep-partnership',
    'established',
    'building-trust',
    'getting-started',
    'first-meeting',
  ];

  for (const stage of stages) {
    const threshold = STAGE_THRESHOLDS[stage];
    if (
      metrics.totalConversations >= threshold.minConversations &&
      metrics.daysSinceFirstMeeting >= threshold.minDays &&
      (metrics.currentStreak >= threshold.minStreak || metrics.longestStreak >= threshold.minStreak)
    ) {
      return stage;
    }
  }

  return 'first-meeting';
}

/**
 * Get the current time period for contextual subtitles
 */
function getTimePeriod(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 7) return 'earlyMorning';
  if (hour >= 7 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'lateNight';
}

/**
 * Check if user is returning after absence
 */
function isComeback(lastConversation: number | null): boolean {
  if (!lastConversation) return false;
  const daysSince = (Date.now() - lastConversation) / (1000 * 60 * 60 * 24);
  return daysSince >= 3;
}

/**
 * Pick a random item from an array with deterministic daily selection
 * This ensures the subtitle stays consistent within a day
 */
function pickDailyRandom<T>(items: T[]): T {
  if (items.length === 0) {
    throw new Error('pickDailyRandom called with empty array');
  }
  const dayOfYear = Math.floor(
    (Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / (1000 * 60 * 60 * 24)
  );
  return items[dayOfYear % items.length]!;
}

// ============================================================================
// PUBLIC API
// ============================================================================

/** Features that unlock at certain relationship stages */
export const UNLOCKABLE_FEATURES: Record<string, RelationshipStage> = {
  // Getting Started (2+ conversations)
  'custom-rituals': 'getting-started',
  'relationship-progress': 'getting-started',
  'progress-analytics': 'getting-started',

  // Building Trust (7+ conversations, 3+ days, 2-day streak)
  'memory-browser': 'building-trust',
  'memory-timeline': 'building-trust',
  'wellbeing-dashboard': 'building-trust',
  'prediction-accuracy': 'building-trust',
  'group-coaching': 'building-trust',
  'video-sessions': 'building-trust',

  // Established (20+ conversations, 14+ days, 5-day streak)
  'deep-insights': 'established',
  'conversation-history': 'established',
};

class RelationshipStageService {
  private data: RelationshipData;
  private listeners: Set<(subtitle: string) => void> = new Set();
  private stageChangeListeners: Set<(event: StageChangeEvent) => void> = new Set();
  private factsListeners = new Set<() => void>();
  private facts: RelationshipFactsStatus = 'loading';

  constructor() {
    const loaded = loadRelationshipData();
    const initial = createInitialData();
    // Fill in whatever an older or partial save lacks. A missing metrics object threw
    // here, at module load, and stopped the whole app from starting on every reload.
    this.data = loaded && typeof loaded === 'object'
      ? { ...initial, ...loaded, metrics: { ...initial.metrics, ...loaded.metrics }, memories: loaded.memories ?? [] }
      : initial;
    if (!(this.data.stage in STAGE_KEYS)) this.data.stage = initial.stage;
    this.deduplicateMemories(); // migration for a streak-milestone bug; a no-op on fresh data
    this.updateDaysSinceFirstMeeting();
  }

  /**
   * Remove duplicate memories (migration for streak milestone bug)
   * Keeps the first occurrence of each type+title combination
   */
  private deduplicateMemories(): void {
    const seen = new Set<string>();
    const originalCount = this.data.memories.length;

    this.data.memories = this.data.memories.filter((memory) => {
      const key = `${memory.type}:${memory.title}`;
      if (seen.has(key)) {
        return false; // Skip duplicate
      }
      seen.add(key);
      return true;
    });

    if (this.data.memories.length !== originalCount) {
      log.info(`Cleaned up ${originalCount - this.data.memories.length} duplicate memories`);
      this.save();
    }
  }

  /**
   * Get the current relationship stage
   */
  getStage(): RelationshipStage {
    return this.data.stage;
  }

  /**
   * Get the current engagement metrics
   */
  getMetrics(): EngagementMetrics {
    return { ...this.data.metrics };
  }

  /**
   * Get the dynamic subtitle for Ferni
   * Considers: stage, time of day, streaks, special occasions
   */
  getSubtitle(): string {
    // Custom override takes precedence
    if (this.data.customSubtitle) {
      return this.data.customSubtitle;
    }

    const metrics = this.data.metrics;

    // Special cases first

    // Comeback after absence
    if (isComeback(metrics.lastConversation)) {
      return t('relationshipStages.subtitles.comeback');
    }

    // Celebrating a streak (show at established+ stages)
    if (
      this.data.stage !== 'first-meeting' &&
      this.data.stage !== 'getting-started' &&
      metrics.currentStreak >= 3
    ) {
      // 30% chance to show streak celebration
      if (Math.random() < 0.3) {
        return streakSubtitle(metrics.currentStreak);
      }
    }

    // Time-based contextual (20% chance once established)
    if (this.data.stage === 'established' || this.data.stage === 'deep-partnership') {
      if (Math.random() < 0.2) {
        const period = getTimePeriod();
        const count = TIME_SUBTITLE_COUNTS[period];
        if (count) {
          return pickDailyRandom(variants(`relationshipStages.subtitles.time.${period}`, count));
        }
      }
    }

    // Default: stage-based subtitle
    const subtitles = variants(
      `relationshipStages.subtitles.${STAGE_KEYS[this.data.stage]}`,
      STAGE_SUBTITLE_COUNT
    );
    return pickDailyRandom(subtitles);
  }

  /**
   * Record a conversation session
   * Call this when the user has a meaningful interaction
   * Returns stage change event if stage advanced
   */
  recordConversation(): StageChangeEvent | null {
    const now = Date.now();
    const nowIso = new Date().toISOString();
    const today = new Date().toDateString();
    const lastConvDate = this.data.metrics.lastConversation
      ? new Date(this.data.metrics.lastConversation).toDateString()
      : null;

    const previousStage = this.data.stage;
    const isFirstConversation = this.data.metrics.totalConversations === 0;
    const wasComeback = isComeback(this.data.metrics.lastConversation);

    // Update metrics
    this.data.metrics.totalConversations++;

    // Update streak
    if (lastConvDate === today) {
      // Same day, no streak change
    } else if (lastConvDate === new Date(now - 86400000).toDateString()) {
      // Consecutive day
      this.data.metrics.currentStreak++;
    } else if (lastConvDate === null) {
      // First conversation
      this.data.metrics.currentStreak = 1;
    } else {
      // Streak broken
      this.data.metrics.currentStreak = 1;
    }

    // Check for streak milestones (7, 14, 30, 60, 100 days)
    const streakMilestones = [7, 14, 30, 60, 100];
    if (streakMilestones.includes(this.data.metrics.currentStreak)) {
      this.addMemory({
        type: 'streak-milestone',
        title: t('relationshipStages.memories.streakTitle', { days: this.data.metrics.currentStreak }),
        description: t('relationshipStages.memories.streakDescription', {
          days: this.data.metrics.currentStreak,
        }),
      });
    }

    // Update longest streak
    if (this.data.metrics.currentStreak > this.data.metrics.longestStreak) {
      this.data.metrics.longestStreak = this.data.metrics.currentStreak;
    }

    this.data.metrics.lastConversation = now;

    // Record first conversation memory
    if (isFirstConversation) {
      this.addMemory({
        type: 'first-conversation',
        title: t('relationshipStages.memories.firstConversationTitle'),
        description: t('relationshipStages.memories.firstConversationDescription'),
      });
    }

    // Record comeback memory
    if (wasComeback && !isFirstConversation) {
      this.addMemory({
        type: 'comeback',
        title: t('relationshipStages.memories.comebackTitle'),
        description: t('relationshipStages.memories.comebackDescription'),
      });
    }

    // Recalculate stage
    this.updateDaysSinceFirstMeeting();
    const newStage = calculateStage(this.data.metrics);

    let stageChangeEvent: StageChangeEvent | null = null;

    if (newStage !== previousStage) {
      log.info(`🎭 Relationship evolved: ${previousStage} → ${newStage}`);
      this.data.stage = newStage;

      // Create stage change event
      stageChangeEvent = {
        previousStage,
        newStage,
        timestamp: nowIso,
      };

      // Add memory for stage advancement
      const stageUpMsg = getStageUp(newStage);
      this.addMemory({
        type: 'stage-up',
        title: stageUpMsg.title,
        description: stageUpMsg.message,
      });

      // Notify stage change listeners
      this.stageChangeListeners.forEach((listener) => listener(stageChangeEvent!));
    }

    this.save();
    this.notifyListeners();

    return stageChangeEvent;
  }

  /**
   * Add a memory to the relationship history
   * Prevents duplicates for streak-milestones and stage-ups by checking type+title
   */
  private addMemory(memory: Omit<RelationshipMemory, 'id' | 'timestamp' | 'stage'>): void {
    // Deduplicate: Don't add if same type+title already exists
    // This prevents duplicate streak milestones and stage-up messages
    const isDuplicate = this.data.memories.some(
      (m) => m.type === memory.type && m.title === memory.title
    );
    if (isDuplicate) {
      log.debug('Skipping duplicate memory:', memory.title);
      return;
    }

    this.data.memories.push({
      ...memory,
      id: generateMemoryId(),
      timestamp: new Date().toISOString(),
      stage: this.data.stage,
    });

    // Keep only last 50 memories
    if (this.data.memories.length > 50) {
      this.data.memories = this.data.memories.slice(-50);
    }
  }

  /**
   * Record a milestone achievement
   */
  recordMilestone(): void {
    this.data.metrics.milestonesReached++;
    this.save();
    this.notifyListeners();
  }

  /**
   * Record an insight shared
   */
  recordInsight(): void {
    this.data.metrics.insightsShared++;
    this.save();
    
    // 🤲 Sidekick: Dispatch insights generated event for avatar sidekick
    document.dispatchEvent(new CustomEvent('ferni:insights-generated', {
      detail: { totalInsights: this.data.metrics.insightsShared }
    }));
  }

  /**
   * Set a custom subtitle (user override)
   */
  setCustomSubtitle(subtitle: string | null): void {
    this.data.customSubtitle = subtitle || undefined;
    this.save();
    this.notifyListeners();
  }

  /**
   * Subscribe to subtitle changes
   */
  onSubtitleChange(listener: (subtitle: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Subscribe to stage changes (for celebrations!)
   */
  onStageChange(listener: (event: StageChangeEvent) => void): () => void {
    this.stageChangeListeners.add(listener);
    return () => this.stageChangeListeners.delete(listener);
  }

  /**
   * Get a description of the current stage
   */
  getStageDescription(): string {
    return getTranslatedStageDescription(this.data.stage);
  }

  /**
   * Get the human-readable name of the current stage
   */
  getStageName(): string {
    return getTranslatedStageName(this.data.stage);
  }

  /**
   * Get stage-up celebration message for a stage
   */
  getStageUpMessage(stage: RelationshipStage): { title: string; message: string } {
    return getStageUp(stage);
  }

  /**
   * Get a greeting appropriate for the relationship stage
   */
  getGreeting(): string {
    return pickDailyRandom(variants(`relationshipStages.greetings.${STAGE_KEYS[this.data.stage]}`, 3));
  }

  /**
   * Get a relationship-aware comment for Ferni to use
   */
  getRelationshipComment(): string {
    const comments = variants(`relationshipStages.comments.${STAGE_KEYS[this.data.stage]}`, 3);
    return comments[Math.floor(Math.random() * comments.length)]!;
  }

  /**
   * Check if a feature is unlocked at the current stage
   */
  isFeatureUnlocked(featureId: string): boolean {
    const requiredStage = UNLOCKABLE_FEATURES[featureId];
    if (!requiredStage) return true; // Unknown features are unlocked by default

    const stageOrder: RelationshipStage[] = [
      'first-meeting',
      'getting-started',
      'building-trust',
      'established',
      'deep-partnership',
    ];

    const currentIndex = stageOrder.indexOf(this.data.stage);
    const requiredIndex = stageOrder.indexOf(requiredStage);

    return currentIndex >= requiredIndex;
  }

  /**
   * Get unlock progress for a specific feature
   * Returns progress info and friendly hint text
   */
  getFeatureUnlockProgress(featureId: string): {
    isUnlocked: boolean;
    requiredStage: RelationshipStage | null;
    progress: number;
    hint: string;
  } {
    const requiredStage = UNLOCKABLE_FEATURES[featureId];
    if (!requiredStage) {
      return { isUnlocked: true, requiredStage: null, progress: 1, hint: '' };
    }

    if (this.isFeatureUnlocked(featureId)) {
      return { isUnlocked: true, requiredStage, progress: 1, hint: '' };
    }

    const threshold = STAGE_THRESHOLDS[requiredStage];
    const metrics = this.data.metrics;

    // Calculate progress towards the required stage
    const convProgress = Math.min(1, metrics.totalConversations / threshold.minConversations);
    const daysProgress = Math.min(1, metrics.daysSinceFirstMeeting / threshold.minDays);
    const streakProgress = Math.min(
      1,
      Math.max(metrics.currentStreak, metrics.longestStreak) / threshold.minStreak
    );
    const progress = (convProgress + daysProgress + streakProgress) / 3;

    // Generate friendly hint
    let hint: string;
    if (metrics.totalConversations < threshold.minConversations) {
      const remaining = threshold.minConversations - metrics.totalConversations;
      hint = tp('relationshipStages.moreChats', remaining);
    } else if (metrics.daysSinceFirstMeeting < threshold.minDays) {
      const remaining = threshold.minDays - metrics.daysSinceFirstMeeting;
      hint = tp('relationshipStages.moreDays', remaining);
    } else {
      hint = getStageUnlockMessage(requiredStage);
    }

    return { isUnlocked: false, requiredStage, progress, hint };
  }

  /**
   * Get all relationship memories
   */
  getMemories(): RelationshipMemory[] {
    return [...this.data.memories].reverse(); // Most recent first
  }

  /**
   * Get the first meeting date
   */
  getFirstMeetingDate(): Date {
    return new Date(this.data.firstMeetingDate);
  }

  /**
   * Get days since first meeting (relationship age)
   */
  getRelationshipAge(): number {
    return this.data.metrics.daysSinceFirstMeeting;
  }

  /**
   * Get progress to next stage
   */
  getProgressToNextStage(): {
    nextStage: RelationshipStage | null;
    progress: number;
    requirement: string;
  } {
    const stageOrder: RelationshipStage[] = [
      'first-meeting',
      'getting-started',
      'building-trust',
      'established',
      'deep-partnership',
    ];

    const currentIndex = stageOrder.indexOf(this.data.stage);
    const nextStage = stageOrder[currentIndex + 1];
    if (!nextStage) {
      return { nextStage: null, progress: 1, requirement: t('relationshipStages.requirement.max') };
    }
    const threshold = STAGE_THRESHOLDS[nextStage];
    if (!threshold) {
      return { nextStage, progress: 0, requirement: t('relationshipStages.requirement.keepConnecting') };
    }
    const metrics = this.data.metrics;

    // Progress averages only the requirements this stage actually has. A zero
    // requirement is not progress: counting it as met showed 67% with 0 conversations.
    const bestStreak = Math.max(metrics.currentStreak, metrics.longestStreak);
    const requirements: Array<[value: number, min: number]> = [
      [metrics.totalConversations, threshold.minConversations],
      [metrics.daysSinceFirstMeeting, threshold.minDays],
      [bestStreak, threshold.minStreak],
    ];
    const parts = requirements.filter(([, min]) => min > 0).map(([value, min]) => Math.min(1, value / min));
    const progress = parts.length > 0 ? parts.reduce((a, b) => a + b, 0) / parts.length : 1;

    const remaining: string[] = [];
    if (metrics.totalConversations < threshold.minConversations) {
      remaining.push(
        tp('relationshipStages.requirement.conversations', threshold.minConversations - metrics.totalConversations)
      );
    }
    if (metrics.daysSinceFirstMeeting < threshold.minDays) {
      remaining.push(
        tp('relationshipStages.requirement.days', threshold.minDays - metrics.daysSinceFirstMeeting)
      );
    }
    if (bestStreak < threshold.minStreak) {
      remaining.push(t('relationshipStages.requirement.streak', { days: threshold.minStreak }));
    }

    return {
      nextStage,
      progress,
      requirement:
        remaining.length > 0
          ? t('relationshipStages.requirement.need', {
              list: new Intl.ListFormat(getLocale(), { type: 'unit' }).format(remaining),
            })
          : t('menu.almostThere'),
    };
  }

  /**
   * Reset to first meeting (mainly for testing)
   */
  reset(): void {
    this.data = createInitialData();
    this.save();
    this.notifyListeners();
  }

  private updateDaysSinceFirstMeeting(): void {
    const firstMeeting = new Date(this.data.firstMeetingDate).getTime();
    const now = Date.now();
    this.data.metrics.daysSinceFirstMeeting = Math.floor(
      (now - firstMeeting) / (1000 * 60 * 60 * 24)
    );
  }

  private save(): void {
    this.data.lastUpdated = new Date().toISOString();
    saveRelationshipData(this.data);
    // Sync to backend (fire and forget)
    void this.syncToBackend();
  }

  private notifyListeners(): void {
    const subtitle = this.getSubtitle();
    this.listeners.forEach((listener) => listener(subtitle));
  }

  /**
   * Sync relationship data to backend for persistence across devices
   */
  private async syncToBackend(): Promise<void> {
    const userId = localStorage.getItem('ferni_user_id');
    if (!userId) return;

    try {
      await apiPost('/api/relationship/progress', {
        userId,
        stage: this.data.stage,
        metrics: this.data.metrics,
        firstMeetingDate: this.data.firstMeetingDate,
        memoriesCount: this.data.memories.length,
      });
      log.debug('Relationship data synced to backend');
    } catch {
      // Silent fail - localStorage is the primary store
      log.debug('Backend sync failed (non-critical)');
    }
  }

  /** Where the server's numbers are. Until 'known', no surface shows a count or a stage. */
  factsStatus(): RelationshipFactsStatus {
    return this.facts;
  }

  /** Called whenever the server's numbers arrive or change (not a stage-up celebration). */
  onFactsChange(listener: () => void): () => void {
    this.factsListeners.add(listener);
    return () => this.factsListeners.delete(listener);
  }

  /**
   * Take the server's record (sessions together): the stage and counts every surface shows.
   * It replaces whatever this device counted; a failed refresh keeps numbers already known.
   */
  async loadFromBackend(): Promise<boolean> {
    const facts = await fetchRelationshipFacts().catch(() => null);
    if (!facts) {
      if (this.facts === 'loading') this.facts = 'unavailable';
    } else {
      const { conversations, daysTogether, currentStreak, longestStreak } = facts;
      this.data.stage = facts.stage;
      this.data.metrics = {
        ...this.data.metrics,
        totalConversations: conversations,
        daysSinceFirstMeeting: daysTogether,
        currentStreak,
        longestStreak,
      };
      if (facts.firstMeetingDate) this.data.firstMeetingDate = facts.firstMeetingDate;
      this.facts = 'known';
      this.notifyListeners();
    }
    this.factsListeners.forEach((listener) => listener());
    return facts !== null;
  }
}

// ============================================================================
// SINGLETON EXPORT
// ============================================================================

export const relationshipStageService = new RelationshipStageService();

// Export individual functions for convenience
export const getFerniSubtitle = () => relationshipStageService.getSubtitle();
export const getRelationshipStage = () => relationshipStageService.getStage();
export const getFerniGreeting = () => relationshipStageService.getGreeting();
export const getRelationshipComment = () => relationshipStageService.getRelationshipComment();
export const isFeatureUnlocked = (id: string) => relationshipStageService.isFeatureUnlocked(id);
export const getRelationshipMemories = () => relationshipStageService.getMemories();
export const getFeatureUnlockProgress = (id: string) =>
  relationshipStageService.getFeatureUnlockProgress(id);

// ============================================================================
// EVENT-DRIVEN CONVERSATION TRACKING
// Single source of truth - listens to ferni:conversation-start
// ============================================================================

let isEventListenerSetup = false;

/**
 * Set up event listeners for automatic conversation tracking.
 * This is the single source of truth - all conversation tracking flows through here.
 */
function setupEventListeners(): void {
  if (isEventListenerSetup) return;
  isEventListenerSetup = true;

  // Listen to conversation start event (the canonical event)
  window.addEventListener('ferni:conversation-start', () => {
    const stageChange = relationshipStageService.recordConversation();

    // Dispatch stage change event if stage advanced
    if (stageChange) {
      log.info('Relationship stage advanced!', {
        from: stageChange.previousStage,
        to: stageChange.newStage,
      });

      window.dispatchEvent(
        new CustomEvent('ferni:stage-change', {
          detail: stageChange,
        })
      );
    }
  });

  log.debug('Relationship service event listeners initialized');
}

let factsSyncStarted = false;
const FACTS_RETRY_MS = 30_000; // one retry after a failed first load, unless a later load got it

/** Load the server's numbers now, and again after each call (the count changes when one ends). */
export function startRelationshipFacts(): void {
  if (factsSyncStarted) return;
  factsSyncStarted = true;
  const load = () => relationshipStageService.loadFromBackend();
  void load().then((ok) => ok || setTimeout(() => relationshipStageService.factsStatus() === 'known' || void load(), FACTS_RETRY_MS));
  window.addEventListener('ferni:conversation-end', () => void load());
}

/**
 * Initialize relationship service and try to sync from backend
 */
export async function initRelationshipSync(): Promise<void> {
  setupEventListeners();
  await relationshipStageService.loadFromBackend();
}
