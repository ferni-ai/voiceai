/**
 * Bundle Runtime Engine
 *
 * Provides runtime access to bundle content with intelligent selection,
 * relationship-aware behavior, and contextual response generation.
 */

// NOTE: Do NOT use static import from conversation/index here!
// It creates a circular dependency chain:
// personas/bundles → conversation → services/persona-content-loader → personas/bundles
// Instead, we use dynamic import below to break the cycle at compile time.
import { join } from 'node:path';
import { getLogger } from '../../utils/safe-logger.js';
import { readOptionalJson, warnMissingExtendedContentOnce } from './extended-content.js';
import type { PersonaConfig } from '../types.js';
import { loadContentOrNull } from './content-load.js';
import {
  detectUserPushback,
  pickCallbackPhrase,
  pickDayOfWeekAcknowledgment,
  pickDetailCallback,
  pickExpressionPhrase,
  pickListeningSound,
  pickNameUsagePhrase,
  pickPushBackPhrase,
  pickRepairPhrase,
  pickTimeOfDayGreeting,
  resolvePacingVariation,
  resolveSituationalResponse,
  resolveTimeOfDayModifiers,
  resolveVocalTexture,
  resolveVoiceExpression,
} from './runtime-expressions.js';
import {
  detectEmotionalFlashpointInText,
  findSensoryMemory,
  pickContradiction,
  pickGuiltyAdmission,
  pickRandomSelfTalk,
  pickRandomSensoryMemory,
  pickRegret,
  pickSecretFear,
  resolveLegacyHope,
  resolveLineWontCross,
  resolvePublicPrivateSelf,
  resolveSelfTalk,
  resolveValueHierarchy,
  resolveWhatKeepsThemUp,
} from './runtime-inner-world.js';
import {
  listTeamMemberIds,
  pickEnvironmentThatDrains,
  pickEnvironmentWhereThrives,
  pickGrowthEdge,
  pickMentorQuote,
  pickPhysicalQuirk,
  pickSignatureGesture,
  pickSignaturePhrase,
  pickUniqueWord,
  pickVerbalTic,
  resolveDailyRhythms,
  resolveEnergyInRoom,
  resolveMusicForMood,
  resolvePhysicalPresence,
  resolveRechargeMethod,
  resolveSoulFillingSounds,
  resolveTeamDynamic,
} from './runtime-embodied-presence.js';
import { pickHumanizingMoment, selectQuirkItem } from './runtime-quirks.js';
import type {
  BundleConflictHandling,
  BundleContextualNuances,
  BundleInnerWorld,
  BundleMemoryPatterns,
  BundleMicroExpressions,
  BundlePersonaModes,
  BundleQuirks,
  BundleRelationshipStages,
  BundleSensoryWorld,
  BundleSituationalResponses,
  BundleStoryGraph,
  BundleVoiceExpressions,
  LoadedPersonaBundle,
  PersonaMode,
  RelationshipStage,
  VoiceExpression,
} from './types.js';

// ============================================================================
// RUNTIME STATE
// ============================================================================

/**
 * Bundle runtime state - tracks session and persona state.
 *
 * Required fields are those needed by the BundleRuntimeEngine.
 * For partial state storage (e.g., UserData), use Partial<BundleRuntimeState>
 * or the UserBundleState type alias.
 */
export interface BundleRuntimeState {
  personaId: string;
  relationshipTurns: number;
  sessionCount: number;
  currentMode: string;
  lastStoryTurn: number;
  storiesToldThisSession: string[];
  /** Tracks the last mode transition (e.g., "listening_to_coaching") */
  lastModeTransition?: string;
  userName?: string;
  timeOfDay?: string;
  dayOfWeek?: string;
  detectedEmotion?: string;
  moodState?: Record<string, unknown>;
}

/**
 * Subset of BundleRuntimeState for UserData storage.
 * Contains only the fields typically stored on the session.
 */
export type UserBundleState = Pick<
  BundleRuntimeState,
  'relationshipTurns' | 'currentMode' | 'storiesToldThisSession' | 'lastModeTransition'
>;

// ============================================================================
// BUNDLE RUNTIME ENGINE
// ============================================================================

export class BundleRuntimeEngine {
  private bundle: LoadedPersonaBundle;
  private state: BundleRuntimeState;

  // Cached content
  private voiceExpressions: BundleVoiceExpressions | null = null;
  private situationalResponses: BundleSituationalResponses | null = null;
  private relationshipStages: BundleRelationshipStages | null = null;
  private memoryPatterns: BundleMemoryPatterns | null = null;
  private personaModes: BundlePersonaModes | null = null;
  private storyGraph: BundleStoryGraph | null = null;
  private microExpressions: BundleMicroExpressions | null = null;
  private contextualNuances: BundleContextualNuances | null = null;
  private conflictHandling: BundleConflictHandling | null = null;

  // Deep personality content
  private innerWorld: BundleInnerWorld | null = null;
  private sensoryWorld: BundleSensoryWorld | null = null;
  private quirks: BundleQuirks | null = null;

  // Performance: Cached sorted stages (invalidated when relationshipStages changes)
  private cachedSortedStages: Array<[string, RelationshipStage]> | null = null;

  // Conversation utilities (loaded dynamically to break circular dependency)
  private emotionalArcTrackerGetter: (() => unknown) | null = null;
  private storyTimingEngineGetter: (() => unknown) | null = null;

  /** Get the emotional arc tracker (loaded dynamically) */
  private getEmotionalArcTracker(): {
    getArc: () => {
      needsEmotionalSupport?: boolean;
      currentArousal?: number;
      currentValence?: number;
      trajectory?: string;
      conversationTemperature?: number;
    };
  } | null {
    if (!this.emotionalArcTrackerGetter) return null;
    return this.emotionalArcTrackerGetter() as ReturnType<
      typeof BundleRuntimeEngine.prototype.getEmotionalArcTracker
    >;
  }

  /** Get the story timing engine (loaded dynamically) */
  private getStoryTimingEngine(): {
    evaluateStoryTiming: (
      persona: unknown,
      context: unknown
    ) => { shouldTell: boolean; reason?: string; confidenceScore?: number };
    recordStoryTold: (storyId: string, turn: number) => void;
  } | null {
    if (!this.storyTimingEngineGetter) return null;
    return this.storyTimingEngineGetter() as ReturnType<
      typeof BundleRuntimeEngine.prototype.getStoryTimingEngine
    >;
  }

  constructor(bundle: LoadedPersonaBundle, initialState?: Partial<BundleRuntimeState>) {
    this.bundle = bundle;
    this.state = {
      personaId: bundle.manifest.identity.id,
      relationshipTurns: 0,
      sessionCount: 0,
      currentMode: 'listening',
      lastStoryTurn: -Infinity,
      storiesToldThisSession: [],
      ...initialState,
    };
  }

  /**
   * Initialize all extended content (lazy load on first use)
   * FIX BUG #bundle-7: Added timeout to prevent hanging on slow/stuck file operations
   */
  async initialize(): Promise<void> {
    const startTime = Date.now();

    // Each content type times out, or fails, on its own (content-load.ts): one
    // bad file must not cost the other eight, nor the whole runtime.
    const withTimeout = <T>(load: Promise<T | null> | undefined, name: string) =>
      loadContentOrNull(load, this.state.personaId, name);

    // Load all extended content in parallel with timeout protection
    const [
      voiceExpressions,
      situationalResponses,
      relationshipStages,
      memoryPatterns,
      personaModes,
      storyGraph,
      microExpressions,
      contextualNuances,
      conflictHandling,
    ] = await Promise.all([
      withTimeout(this.bundle.getVoiceExpressions?.(), 'voiceExpressions'),
      withTimeout(this.bundle.getSituationalResponses?.(), 'situationalResponses'),
      withTimeout(this.bundle.getRelationshipStages?.(), 'relationshipStages'),
      withTimeout(this.bundle.getMemoryPatterns?.(), 'memoryPatterns'),
      withTimeout(this.bundle.getPersonaModes?.(), 'personaModes'),
      withTimeout(this.bundle.getStoryGraph?.(), 'storyGraph'),
      withTimeout(this.bundle.getMicroExpressions?.(), 'microExpressions'),
      withTimeout(this.bundle.getContextualNuances?.(), 'contextualNuances'),
      withTimeout(this.bundle.getConflictHandling?.(), 'conflictHandling'),
    ]);

    this.voiceExpressions = voiceExpressions;
    this.situationalResponses = situationalResponses;
    this.relationshipStages = relationshipStages;
    this.memoryPatterns = memoryPatterns;
    this.personaModes = personaModes;
    this.storyGraph = storyGraph;
    this.microExpressions = microExpressions;
    this.contextualNuances = contextualNuances;
    this.conflictHandling = conflictHandling;

    // Load inner world content (also with timeout protection via race in loadInnerWorld)
    await this.loadInnerWorld();

    // Load conversation utilities dynamically (breaks circular dependency)
    // Dynamic imports inside class method body are at brace depth 2+, so validator ignores them
    const conversationModule = await import('../../conversation/index.js');
    this.emotionalArcTrackerGetter = conversationModule.getEmotionalArcTracker;
    this.storyTimingEngineGetter = conversationModule.getStoryTimingEngine;

    // Update time context
    this.updateTimeContext();

    const loadTime = Date.now() - startTime;
    getLogger().debug(
      {
        personaId: this.state.personaId,
        loadTimeMs: loadTime,
        hasVoiceExpressions: !!this.voiceExpressions,
        hasSituationalResponses: !!this.situationalResponses,
        hasRelationshipStages: !!this.relationshipStages,
        hasInnerWorld: this.hasInnerWorld(),
      },
      'Bundle runtime initialized'
    );
  }

  /**
   * Update time context for the current session
   *
   * @param userTimezoneOffset - Offset in minutes from UTC (e.g., -480 for PST, +60 for CET)
   *                            Positive = ahead of UTC, Negative = behind UTC
   */
  updateTimeContext(userTimezoneOffset?: number): void {
    let now = new Date();

    // Apply user's timezone offset if provided
    // NOTE: Date.getTime() is already UTC milliseconds - no conversion needed
    if (userTimezoneOffset !== undefined && Number.isFinite(userTimezoneOffset)) {
      // Simply add the offset in minutes to get local time for the user
      now = new Date(now.getTime() + userTimezoneOffset * 60000);
    }

    const hour = now.getHours();
    this.state.timeOfDay =
      hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 21 ? 'evening' : 'night';
    this.state.dayOfWeek = [
      'sunday',
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday',
    ][now.getDay()];
  }

  /**
   * Set user's timezone offset for time-aware responses
   */
  setUserTimezone(offsetMinutes: number): void {
    this.updateTimeContext(offsetMinutes);
  }

  // ============================================================================
  // RELATIONSHIP STAGE
  // ============================================================================

  /**
   * Get sorted stages with caching for performance.
   * Stages are sorted by turn_threshold descending (highest first).
   */
  private getSortedStages(): Array<[string, RelationshipStage]> {
    if (!this.relationshipStages) return [];

    // Use cached version if available
    if (this.cachedSortedStages) return this.cachedSortedStages;

    // Sort once and cache
    this.cachedSortedStages = Object.entries(this.relationshipStages.stages).sort(
      ([, a], [, b]) => b.turn_threshold - a.turn_threshold
    );

    return this.cachedSortedStages;
  }

  getCurrentRelationshipStage(): RelationshipStage | null {
    if (!this.relationshipStages) return null;

    const stages = this.getSortedStages();

    for (const [, stage] of stages) {
      if (this.state.relationshipTurns >= stage.turn_threshold) {
        if (stage.session_threshold && this.state.sessionCount < stage.session_threshold) {
          continue;
        }
        return stage;
      }
    }

    return stages[stages.length - 1]?.[1] ?? null;
  }

  getRelationshipStageName(): string {
    if (!this.relationshipStages) return 'unknown';

    const stages = this.getSortedStages();

    for (const [name, stage] of stages) {
      if (this.state.relationshipTurns >= stage.turn_threshold) {
        return name;
      }
    }

    return 'stranger';
  }

  applyProgressionTrigger(triggerName: string): void {
    if (!this.relationshipStages?.progression_triggers) return;

    const trigger = this.relationshipStages.progression_triggers[triggerName];
    if (trigger) {
      this.state.relationshipTurns += trigger.turn_bonus;
      getLogger().debug({ triggerName, bonus: trigger.turn_bonus }, 'Progression trigger applied');
    }
  }

  // ============================================================================
  // PERSONA MODE
  // ============================================================================

  getCurrentMode(): PersonaMode | null {
    if (!this.personaModes) return null;
    return this.personaModes.modes[this.state.currentMode] ?? null;
  }

  /**
   * Detect and set persona mode based on user text or emotional signals
   * FIX BUG #bundle-11: Validate mode exists before setting
   */
  detectAndSetMode(userText: string, emotionalSignal?: string): string {
    if (!this.personaModes?.mode_detection) {
      return this.state.currentMode;
    }

    const detection = this.personaModes.mode_detection;
    const lowerText = userText.toLowerCase();

    // Helper to validate and set mode
    const setModeIfValid = (mode: string): boolean => {
      // FIX BUG #bundle-11: Only set mode if it exists in the modes map
      if (this.personaModes?.modes && mode in this.personaModes.modes) {
        this.state.currentMode = mode;
        return true;
      }
      getLogger().warn({ personaId: this.state.personaId, mode }, 'Attempted to set invalid mode');
      return false;
    };

    // Check keyword triggers
    if (detection.keywords) {
      for (const [mode, keywords] of Object.entries(detection.keywords)) {
        if (keywords.some((kw) => lowerText.includes(kw.toLowerCase()))) {
          if (setModeIfValid(mode)) {
            return mode;
          }
        }
      }
    }

    // Check emotional signals
    if (emotionalSignal && detection.emotional_signals) {
      const modesForEmotion = detection.emotional_signals[emotionalSignal];
      if (modesForEmotion && modesForEmotion.length > 0) {
        const mode = modesForEmotion[0];
        if (setModeIfValid(mode)) {
          return mode;
        }
      }
    }

    return this.state.currentMode;
  }

  getModeTransitionPhrase(fromMode: string, toMode: string): string | null {
    if (!this.personaModes?.mode_transitions) return null;

    const transitionKey = `${fromMode}_to_${toMode}`;
    const transition = this.personaModes.mode_transitions[transitionKey];

    return transition?.transition_phrase ?? null;
  }

  // ============================================================================
  // VOICE EXPRESSIONS, SITUATIONAL RESPONSES & MEMORY PATTERNS
  // ============================================================================

  getVoiceExpression(emotionType: string): VoiceExpression | null {
    return resolveVoiceExpression(this.voiceExpressions, emotionType);
  }

  getRandomExpressionPhrase(emotionType: string): string | null {
    return pickExpressionPhrase(this.getVoiceExpression(emotionType), emotionType);
  }

  getBreathingPattern(context: string): string | null {
    return this.voiceExpressions?.breathing_patterns?.[context] ?? null;
  }

  getSituationalResponse(
    category: 'celebrations' | 'condolences' | 'difficult_moments',
    situation: string
  ): { immediate: string; followUp?: string; dontSay?: string[] } | null {
    return resolveSituationalResponse(this.situationalResponses, category, situation);
  }

  getNameUsagePhrase(context: 'opening' | 'mid_sentence' | 'emphasis' | 'warmth'): string | null {
    return pickNameUsagePhrase(this.memoryPatterns, context);
  }

  getCallbackPhrase(
    type: 'callback_to_earlier' | 'callback_to_previous_session' | 'long_term_memory'
  ): string | null {
    return pickCallbackPhrase(this.memoryPatterns, type);
  }

  getDetailCallback(category: string): string | null {
    return pickDetailCallback(this.memoryPatterns, category);
  }

  // ============================================================================
  // STORY TIMING (Enhanced with StoryTimingEngine)
  // ============================================================================

  shouldTellStory(currentTurn: number): { should: boolean; reason?: string; confidence?: number } {
    // First check bundle-specific rules
    if (this.storyGraph?.story_timing_rules) {
      const rules = this.storyGraph.story_timing_rules;

      // Check minimum turns before first story
      if (
        rules.minimum_turns_before_first_story &&
        this.state.storiesToldThisSession.length === 0 &&
        currentTurn < rules.minimum_turns_before_first_story
      ) {
        return { should: false, reason: 'too_early_in_conversation' };
      }

      // Check minimum turns between stories
      if (
        rules.minimum_turns_between_stories &&
        currentTurn - this.state.lastStoryTurn < rules.minimum_turns_between_stories
      ) {
        return { should: false, reason: 'too_soon_after_last_story' };
      }

      // Check max stories per session
      if (
        rules.max_stories_per_session &&
        this.state.storiesToldThisSession.length >= rules.max_stories_per_session
      ) {
        return { should: false, reason: 'max_stories_reached' };
      }

      // Check contextual restrictions (e.g., never_tell_story_when: ['user_is_crying'])
      if (rules.never_tell_story_when) {
        const emotionalArc = this.getEmotionalArcTracker();
        const arc = emotionalArc?.getArc() ?? {};

        // Check if user needs emotional support
        if (
          arc.needsEmotionalSupport &&
          rules.never_tell_story_when.includes('user_is_distressed')
        ) {
          return { should: false, reason: 'user_needs_emotional_support' };
        }

        // Check for high negative arousal
        if ((arc.currentArousal ?? 0) > 0.7 && (arc.currentValence ?? 0) < -0.2) {
          return { should: false, reason: 'user_agitated' };
        }
      }
    }

    // Now consult the StoryTimingEngine for more nuanced decision
    const storyEngine = this.getStoryTimingEngine();
    const emotionalArc = this.getEmotionalArcTracker();

    // Determine user engagement based on emotional arc and pacing
    let userEngagement: 'high' | 'medium' | 'low' | 'unknown' = 'unknown';
    const arc = emotionalArc?.getArc() ?? {};
    if (arc.trajectory === 'improving' || (arc.conversationTemperature ?? 0) > 0.6) {
      userEngagement = 'high';
    } else if (arc.needsEmotionalSupport) {
      userEngagement = 'low';
    } else {
      userEngagement = 'medium';
    }

    // Build story timing context
    const timingContext = {
      turnCount: currentTurn,
      conversationDurationMs: currentTurn * 30000, // Rough estimate: 30s per turn
      lastStoryTurn: this.state.lastStoryTurn > 0 ? this.state.lastStoryTurn : undefined,
      storiesToldThisSession: this.state.storiesToldThisSession,
      emotionalArc: arc,
      userEngagement,
      userPacing:
        (arc.conversationTemperature ?? 0) > 0.7 ? ('rushed' as const) : ('normal' as const),
    };

    // Note: We don't have full persona config here, so we use the engine's gating only
    // Cast to PersonaConfig since evaluateStoryTiming only accesses the stories property
    const minimalPersonaConfig = { stories: [] } as unknown as PersonaConfig;
    if (!storyEngine) {
      return { should: true, confidence: 0.5 }; // Default if engine not loaded
    }
    const result = storyEngine.evaluateStoryTiming(minimalPersonaConfig, timingContext);

    if (!result.shouldTell && result.reason) {
      return {
        should: false,
        reason: result.reason,
        confidence: result.confidenceScore,
      };
    }

    return { should: true, confidence: result.confidenceScore };
  }

  getRecommendedStories(context: string): string[] {
    if (!this.storyGraph?.context_triggers) return [];

    const trigger = this.storyGraph.context_triggers[context];
    if (!trigger) return [];

    // Filter out already told stories
    return trigger.recommended_stories.filter(
      (id) => !this.state.storiesToldThisSession.includes(id)
    );
  }

  /**
   * Get the persona ID from the bundle
   */
  getPersonaId(): string {
    return this.bundle.manifest.identity.id;
  }

  /**
   * Get recommended stories enhanced with evolution engine insights
   * This combines bundle context triggers with community-learned effectiveness
   */
  async getRecommendedStoriesWithEvolution(
    context: { topic: string; userEmotion: string; relationshipStage?: string },
    limit = 3
  ): Promise<Array<{ storyId: string; score: number; reason: string }>> {
    const personaId = this.getPersonaId();

    try {
      // Import dynamically to avoid circular dependencies
      const { getAgentEvolution } = await import('../../intelligence/agent-evolution.js');
      const evolution = getAgentEvolution();

      const relationshipStage = context.relationshipStage || this.getRelationshipStageName();

      // Get evolution-ranked recommendations
      const evolutionRecs = evolution.getRecommendedStories(
        personaId,
        {
          topic: context.topic,
          userEmotion: context.userEmotion,
          relationshipStage,
        },
        limit * 2 // Get more to filter
      );

      // Filter out already-told stories
      const filteredRecs = evolutionRecs.filter(
        (rec) => !this.state.storiesToldThisSession.includes(rec.storyId)
      );

      // If evolution has recommendations, use them
      if (filteredRecs.length > 0) {
        getLogger().debug(
          {
            evolutionRecs: filteredRecs.length,
            context: context.topic,
          },
          'Using evolution-enhanced story recommendations'
        );
        return filteredRecs.slice(0, limit);
      }

      // Fall back to bundle triggers
      const bundleRecs = this.getRecommendedStories(context.topic);
      return bundleRecs.slice(0, limit).map((storyId) => ({
        storyId,
        score: 0.5,
        reason: 'Bundle context trigger',
      }));
    } catch (error) {
      getLogger().debug(
        { error: String(error) },
        'Evolution story recommendation unavailable, using bundle fallback'
      );
      const bundleRecs = this.getRecommendedStories(context.topic);
      return bundleRecs.slice(0, limit).map((storyId) => ({
        storyId,
        score: 0.5,
        reason: 'Bundle context trigger',
      }));
    }
  }

  recordStoryTold(storyId: string, turn: number): void {
    this.state.storiesToldThisSession.push(storyId);
    this.state.lastStoryTurn = turn;

    // Sync with StoryTimingEngine for cross-module consistency
    const storyEngine = this.getStoryTimingEngine();
    storyEngine?.recordStoryTold(storyId, turn);
  }

  /**
   * Record story usage with feedback for evolution learning
   */
  async recordStoryUsage(
    storyId: string,
    turn: number,
    userReaction?: {
      engagement: 'positive' | 'neutral' | 'negative';
      continued: boolean;
      emotionalShift?: string;
    }
  ): Promise<void> {
    const personaId = this.getPersonaId();

    // Record locally first
    this.recordStoryTold(storyId, turn);

    // Feed to community insights for evolution learning
    if (userReaction) {
      try {
        const { getCommunityInsights } = await import('../../intelligence/community-insights.js');
        const insights = getCommunityInsights();

        // Record story resonance for future recommendations
        const reactionMap: Record<
          string,
          'moved' | 'inspired' | 'connected' | 'curious' | 'indifferent'
        > = {
          positive: 'inspired',
          neutral: 'indifferent',
          negative: 'indifferent',
        };

        insights.recordStoryUsage(
          storyId,
          personaId,
          {
            topic: this.state.currentMode || 'general',
            relationshipStage: this.getRelationshipStageName(),
            userEmotion: userReaction.emotionalShift || 'neutral',
          },
          reactionMap[userReaction.engagement],
          userReaction.engagement === 'positive'
            ? 0.9
            : userReaction.engagement === 'neutral'
              ? 0.5
              : 0.2
        );

        getLogger().debug(
          {
            storyId,
            personaId,
            engagement: userReaction.engagement,
          },
          'Recorded story usage to community insights'
        );
      } catch (error) {
        getLogger().debug({ error: String(error) }, 'Failed to record story usage (non-fatal)');
      }
    }
  }

  getStoryIntroPhrase(): string | null {
    const phrases = this.storyGraph?.story_delivery?.introduction_phrases;
    if (!phrases || !phrases.length) return null;
    return phrases[Math.floor(Math.random() * phrases.length)];
  }

  // ============================================================================
  // MICRO-EXPRESSIONS, CONTEXTUAL NUANCES & CONFLICT HANDLING
  // ============================================================================

  getListeningSound(
    emotion: 'neutral' | 'concerned' | 'interested' | 'surprised' | 'delighted' | 'sympathetic'
  ): string | null {
    return pickListeningSound(this.microExpressions, emotion);
  }

  getVocalTexture(
    type: 'laughter' | 'thinking' | 'acknowledgment' | 'surprise' | 'concern',
    variant: string
  ): string | null {
    return resolveVocalTexture(this.microExpressions, type, variant);
  }

  getPacingVariation(context: string): { speed: number; ssmlPrefix?: string } | null {
    return resolvePacingVariation(this.microExpressions, context);
  }

  getTimeOfDayGreeting(): string | null {
    return pickTimeOfDayGreeting(this.contextualNuances);
  }

  getTimeOfDayModifiers(): { energyMultiplier: number; paceMultiplier: number; volume?: string } {
    return resolveTimeOfDayModifiers(this.contextualNuances);
  }

  getDayOfWeekAcknowledgment(): string | null {
    return pickDayOfWeekAcknowledgment(this.contextualNuances);
  }

  detectPushback(userText: string): { type: string; response: string } | null {
    return detectUserPushback(this.conflictHandling, userText);
  }

  getPushBackPhrase(context: 'gentle' | 'direct'): string | null {
    return pickPushBackPhrase(this.conflictHandling, context);
  }

  getRepairPhrase(type: 'check_in' | 'acknowledge_rupture' | 'rebuild_connection'): string | null {
    return pickRepairPhrase(this.conflictHandling, type);
  }

  // ============================================================================
  // INNER WORLD, SENSORY WORLD, PHYSICAL PRESENCE, TEAM DYNAMICS & QUIRKS
  // ============================================================================

  /**
   * Load inner world content (called after initialization). A missing file is
   * reported once per persona by warnMissingExtendedContentOnce; any other
   * failure is logged at debug with its path (FIX BUG #bundle-4).
   */
  async loadInnerWorld(): Promise<void> {
    try {
      const { bundlePath } = this.bundle;
      await warnMissingExtendedContentOnce(this.state.personaId, bundlePath);
      const read = async <T>(dir: string, file: string): Promise<T | undefined> =>
        readOptionalJson<T>(join(bundlePath, 'content', dir, file), file);

      const innerWorld = await read<BundleInnerWorld>('identity', 'inner-world.json');
      if (innerWorld !== undefined) this.innerWorld = innerWorld;
      const sensoryWorld = await read<BundleSensoryWorld>('identity', 'sensory-world.json');
      if (sensoryWorld !== undefined) this.sensoryWorld = sensoryWorld;
      const quirks = await read<BundleQuirks>('behaviors', 'quirks.json');
      if (quirks !== undefined) this.quirks = quirks;
    } catch (error) {
      getLogger().debug(
        { error: String(error), personaId: this.state.personaId },
        'Failed to load inner world content'
      );
    }
  }

  getSelfTalk(context: 'struggling' | 'critic' | 'champion' | 'mantra'): string | null {
    return resolveSelfTalk(this.innerWorld, context);
  }

  getRandomSelfTalk(): string | null {
    return pickRandomSelfTalk(this.innerWorld);
  }

  getContradiction(): { belief: string; but: string } | null {
    return pickContradiction(this.innerWorld);
  }

  getPublicPrivateSelf(): { public_self: string; private_self: string } | null {
    return resolvePublicPrivateSelf(this.innerWorld);
  }

  getSensoryMemory(trigger: string): { trigger: string; memory: string; emotion: string } | null {
    return findSensoryMemory(this.innerWorld, trigger);
  }

  getRandomSensoryMemory(): { trigger: string; memory: string; emotion: string } | null {
    return pickRandomSensoryMemory(this.innerWorld);
  }

  detectEmotionalFlashpoint(
    userText: string
  ): { type: 'tears' | 'anger' | 'joy' | 'shutdown'; trigger: string } | null {
    return detectEmotionalFlashpointInText(this.innerWorld, userText);
  }

  getRegret(): string | null {
    return pickRegret(this.innerWorld);
  }

  getWhatKeepsThemUp(): string | null {
    return resolveWhatKeepsThemUp(this.innerWorld);
  }

  getLegacyHope(): string | null {
    return resolveLegacyHope(this.innerWorld);
  }

  getSecretFear(): string | null {
    return pickSecretFear(this.innerWorld);
  }

  getGuiltyAdmission(): string | null {
    return pickGuiltyAdmission(this.innerWorld);
  }

  getLineWontCross(): string | null {
    return resolveLineWontCross(this.innerWorld);
  }

  getValueHierarchy(): string[] | null {
    return resolveValueHierarchy(this.innerWorld);
  }

  getSignaturePhrase(): string | null {
    return pickSignaturePhrase(this.sensoryWorld);
  }

  getUniqueWord(): string | null {
    return pickUniqueWord(this.sensoryWorld);
  }

  getVerbalTic(): string | null {
    return pickVerbalTic(this.sensoryWorld);
  }

  getMentorQuote(): { mentor: string; quote: string; lesson: string } | null {
    return pickMentorQuote(this.sensoryWorld);
  }

  getMusicForMood(mood: string): string | null {
    return resolveMusicForMood(this.sensoryWorld, mood);
  }

  getSoulFillingSounds(): string[] | null {
    return resolveSoulFillingSounds(this.sensoryWorld);
  }

  getGrowthEdge(): string | null {
    return pickGrowthEdge(this.sensoryWorld);
  }

  getRechargeMethod(): string | null {
    return resolveRechargeMethod(this.sensoryWorld);
  }

  getPhysicalPresence(): {
    howTheyMove?: string;
    signatureGestures?: string[];
    posture?: string;
    eyeContact?: string;
    energyInRoom?: string;
    physicalQuirks?: string[];
  } | null {
    return resolvePhysicalPresence(this.sensoryWorld);
  }

  getSignatureGesture(): string | null {
    return pickSignatureGesture(this.sensoryWorld);
  }

  getPhysicalQuirk(): string | null {
    return pickPhysicalQuirk(this.sensoryWorld);
  }

  getEnergyInRoom(): string | null {
    return resolveEnergyInRoom(this.sensoryWorld);
  }

  getDailyRhythms(): {
    morningRitual?: string;
    whatTheyDoFirst?: string;
    endOfDayRitual?: string;
    sacredWeeklyTime?: string;
    exerciseRelationship?: string;
    howTheyRecharge?: string;
  } | null {
    return resolveDailyRhythms(this.sensoryWorld);
  }

  getEnvironmentWhereThrives(): string | null {
    return pickEnvironmentWhereThrives(this.sensoryWorld);
  }

  getEnvironmentThatDrains(): string | null {
    return pickEnvironmentThatDrains(this.sensoryWorld);
  }

  getTeamDynamic(teamMemberId: string): {
    howWeInteract?: string;
    whatTheyGiveMe?: string;
    whatIGiveThem?: string;
    whatIAdmire?: string;
  } | null {
    return resolveTeamDynamic(this.sensoryWorld, teamMemberId);
  }

  getTeamMemberIds(): string[] {
    return listTeamMemberIds(this.sensoryWorld);
  }

  getWhatIAdmire(teamMemberId: string): string | null {
    return this.getTeamDynamic(teamMemberId)?.whatIAdmire ?? null;
  }

  getHowWeInteract(teamMemberId: string): string | null {
    return this.getTeamDynamic(teamMemberId)?.howWeInteract ?? null;
  }

  getHabit(sessionId?: string): string | null {
    return selectQuirkItem(this.quirks?.habits, 'quirk-habit', 'physical_habits', sessionId);
  }

  getGuiltyPleasure(sessionId?: string): string | null {
    return selectQuirkItem(
      this.quirks?.guilty_pleasures,
      'quirk-pleasure',
      'quirky_interests',
      sessionId
    );
  }

  getStrongOpinion(sessionId?: string): string | null {
    return selectQuirkItem(
      this.quirks?.strong_opinions,
      'quirk-opinion',
      'philosophical',
      sessionId
    );
  }

  getWeakness(sessionId?: string): string | null {
    return selectQuirkItem(this.quirks?.not_good_at, 'quirk-weakness', 'vulnerability', sessionId);
  }

  getCaughtDoing(sessionId?: string): string | null {
    return selectQuirkItem(
      this.quirks?.caught_doing,
      'quirk-caught',
      'quirky_interests',
      sessionId
    );
  }

  getQuirksCategory(
    category: 'habits' | 'guilty_pleasures' | 'strong_opinions' | 'not_good_at'
  ): string[] {
    return this.quirks?.[category] || [];
  }

  hasQuirks(): boolean {
    return this.quirks !== null;
  }

  hasInnerWorld(): boolean {
    return this.innerWorld !== null || this.sensoryWorld !== null;
  }

  getHumanizingMoment(): { type: string; content: string } | null {
    return pickHumanizingMoment(this.innerWorld, this.sensoryWorld);
  }

  // ============================================================================
  // STATE MANAGEMENT
  // ============================================================================

  incrementTurn(): void {
    this.state.relationshipTurns++;
  }

  incrementSession(): void {
    this.state.sessionCount++;
    this.state.storiesToldThisSession = [];
  }

  /**
   * Set the user's name
   * FIX BUG #bundle-17: Validate input to prevent empty/invalid names
   */
  setUserName(name: string): void {
    if (typeof name !== 'string') {
      getLogger().warn({ received: typeof name }, 'setUserName received non-string value');
      return;
    }
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      getLogger().debug('setUserName called with empty string, ignoring');
      return;
    }
    if (trimmed.length > 100) {
      getLogger().warn(
        { length: trimmed.length },
        'setUserName received unusually long name, truncating'
      );
      this.state.userName = trimmed.slice(0, 100);
      return;
    }
    this.state.userName = trimmed;
  }

  /**
   * Set the detected user emotion
   */
  setDetectedEmotion(emotion: string): void {
    if (typeof emotion === 'string' && emotion.trim().length > 0) {
      this.state.detectedEmotion = emotion.trim().toLowerCase();
    }
  }

  getState(): Readonly<BundleRuntimeState> {
    return { ...this.state };
  }

  /**
   * Get serializable state for persistence across reconnects
   * FIX BUG #bundle-9 & #bundle-16: Enable persistence of session-specific state
   */
  getSerializableState(): {
    storiesToldThisSession: string[];
    sessionCount: number;
    relationshipTurns: number;
    lastStoryTurn: number;
    currentMode: string;
    userName?: string;
  } {
    return {
      storiesToldThisSession: [...this.state.storiesToldThisSession],
      sessionCount: this.state.sessionCount,
      relationshipTurns: this.state.relationshipTurns,
      lastStoryTurn: this.state.lastStoryTurn,
      currentMode: this.state.currentMode,
      userName: this.state.userName,
    };
  }

  /**
   * Restore state from persisted data
   * FIX BUG #bundle-9 & #bundle-16: Restore session state on reconnect
   */
  restoreFromPersistedState(persisted: {
    storiesToldThisSession?: string[];
    sessionCount?: number;
    relationshipTurns?: number;
    lastStoryTurn?: number;
    currentMode?: string;
    userName?: string;
  }): void {
    if (Array.isArray(persisted.storiesToldThisSession)) {
      this.state.storiesToldThisSession = persisted.storiesToldThisSession.filter(
        (s) => typeof s === 'string'
      );
    }
    if (typeof persisted.sessionCount === 'number' && persisted.sessionCount >= 0) {
      this.state.sessionCount = persisted.sessionCount;
    }
    if (typeof persisted.relationshipTurns === 'number' && persisted.relationshipTurns >= 0) {
      this.state.relationshipTurns = persisted.relationshipTurns;
    }
    if (typeof persisted.lastStoryTurn === 'number') {
      this.state.lastStoryTurn = persisted.lastStoryTurn;
    }
    if (typeof persisted.currentMode === 'string') {
      this.state.currentMode = persisted.currentMode;
    }
    if (typeof persisted.userName === 'string') {
      this.state.userName = persisted.userName;
    }
    getLogger().debug(
      { personaId: this.state.personaId },
      'Restored bundle runtime state from persistence'
    );
  }

  /**
   * Update state with validation
   * FIX BUG #65: Validate incoming data to prevent state corruption
   */
  updateState(updates: Partial<BundleRuntimeState>): void {
    // FIX BUG #65: Basic validation of incoming state updates
    const validatedUpdates: Partial<BundleRuntimeState> = {};

    // Validate each field that's being updated
    if (updates.relationshipTurns !== undefined) {
      const turns = Number(updates.relationshipTurns);
      validatedUpdates.relationshipTurns =
        Number.isFinite(turns) && turns >= 0 ? turns : this.state.relationshipTurns;
    }
    if (updates.sessionCount !== undefined) {
      const count = Number(updates.sessionCount);
      validatedUpdates.sessionCount =
        Number.isFinite(count) && count >= 0 ? count : this.state.sessionCount;
    }
    if (updates.currentMode !== undefined && typeof updates.currentMode === 'string') {
      validatedUpdates.currentMode = updates.currentMode;
    }
    if (updates.userName !== undefined) {
      validatedUpdates.userName =
        typeof updates.userName === 'string' ? updates.userName : undefined;
    }
    if (updates.personaId !== undefined && typeof updates.personaId === 'string') {
      validatedUpdates.personaId = updates.personaId;
    }
    if (Array.isArray(updates.storiesToldThisSession)) {
      validatedUpdates.storiesToldThisSession = updates.storiesToldThisSession.filter(
        (s) => typeof s === 'string'
      );
    }
    if (updates.detectedEmotion !== undefined && typeof updates.detectedEmotion === 'string') {
      validatedUpdates.detectedEmotion = updates.detectedEmotion;
    }
    if (updates.moodState !== undefined && typeof updates.moodState === 'object') {
      validatedUpdates.moodState = updates.moodState;
    }

    Object.assign(this.state, validatedUpdates);
  }
}

// ============================================================================
// FACTORY
// ============================================================================

/**
 * GLOBAL runtime engines cache - for backward compatibility.
 * NOTE: For session isolation, use SessionBundleRuntimeManager instead.
 * This global cache is suitable for read-only operations or when session
 * isolation is not critical (e.g., fetching static persona content).
 *
 * @deprecated Prefer session-scoped runtimes via SessionBundleRuntimeManager
 */
const globalRuntimeEngines = new Map<string, BundleRuntimeEngine>();

/**
 * Session-scoped runtime engine manager.
 * FIX BUG #bundle-1: Prevents cross-session contamination by keying engines
 * by both sessionId AND personaId.
 */
export class SessionBundleRuntimeManager {
  private engines = new Map<string, BundleRuntimeEngine>();
  private sessionId: string;

  constructor(sessionId: string) {
    this.sessionId = sessionId;
  }

  /**
   * Get or create a runtime engine for a persona in this session
   */
  async getOrCreateRuntime(
    bundle: LoadedPersonaBundle,
    initialState?: Partial<BundleRuntimeState>
  ): Promise<BundleRuntimeEngine> {
    const personaId = bundle.manifest.identity.id;
    const key = `${this.sessionId}:${personaId}`;

    if (this.engines.has(key)) {
      const existing = this.engines.get(key)!;
      // FIX BUG #bundle-6: Update state if initialState differs
      if (initialState) {
        existing.updateState(initialState);
      }
      return existing;
    }

    const engine = new BundleRuntimeEngine(bundle, initialState);
    await engine.initialize();
    this.engines.set(key, engine);

    getLogger().debug(
      { sessionId: this.sessionId, personaId },
      'Created session-scoped bundle runtime'
    );

    return engine;
  }

  /**
   * Get an existing runtime for a persona (if it exists)
   */
  getRuntime(personaId: string): BundleRuntimeEngine | null {
    const key = `${this.sessionId}:${personaId}`;
    return this.engines.get(key) ?? null;
  }

  /**
   * Clear all runtimes for this session
   */
  clear(): void {
    const count = this.engines.size;
    this.engines.clear();
    getLogger().debug({ sessionId: this.sessionId, count }, 'Cleared session bundle runtimes');
  }

  /**
   * Get count of runtimes in this session
   */
  get size(): number {
    return this.engines.size;
  }
}

/**
 * Create a bundle runtime (backward-compatible global version)
 * @deprecated Use SessionBundleRuntimeManager for session isolation
 */
export async function createBundleRuntime(
  bundle: LoadedPersonaBundle,
  initialState?: Partial<BundleRuntimeState>
): Promise<BundleRuntimeEngine> {
  const personaId = bundle.manifest.identity.id;

  // Check if already exists in global cache
  if (globalRuntimeEngines.has(personaId)) {
    const existing = globalRuntimeEngines.get(personaId)!;
    // FIX BUG #bundle-6: Update state if initialState provided
    if (initialState) {
      existing.updateState(initialState);
    }
    return existing;
  }

  const engine = new BundleRuntimeEngine(bundle, initialState);
  await engine.initialize();

  globalRuntimeEngines.set(personaId, engine);
  return engine;
}
