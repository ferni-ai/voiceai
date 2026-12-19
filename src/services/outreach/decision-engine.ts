/**
 * Outreach Decision Engine
 *
 * The brain that decides WHEN, WHY, WHO, HOW, and WHAT to say for proactive outreach.
 *
 * This engine orchestrates all outreach decisions, ensuring:
 * - Right timing (learned patterns + preferences)
 * - Right persona (who should reach out)
 * - Right channel (call vs text vs email)
 * - Right message (persona-specific voice)
 * - Right frequency (rate limiting)
 */

import { EventEmitter } from 'events';
import { clearNamedInterval, registerInterval } from '../../utils/interval-manager.js';
import { getLogger } from '../../utils/safe-logger.js';
import type { AgentId } from '../agent-bus.js';
import { loadPendingTriggers, saveTrigger } from './firestore-persistence.js';
import { generateOutreach, selectPersonaForOutreach } from './persona-voice-generator.js';
import {
  evaluateTiming as evaluateTimingWindow,
  getNextDay,
  getNextWeek,
} from './scheduling/send-window-optimizer.js';
import {
  clearHistory as clearHistoryFromMetrics,
  getAnalytics as getAnalyticsFromMetrics,
  getOutreachHistory as getHistoryFromMetrics,
  loadOutreachHistoryFromFirestore as loadHistoryFromFirestore,
  pruneHistory as pruneHistoryFromMetrics,
  recordDecision as recordDecisionToHistory,
} from './analytics/engagement-metrics.js';
import type { CheckInType } from './onboarding-checkin-arc.js';
import { getRedisCache } from '../../memory/redis-cache.js';
import { abuseHoldNow } from '../safety/index.js';
import {
  DEFAULT_DECISION_ENGINE_CONFIG,
  buildOutreachContext,
  determineOutreachTone,
  selectOutreachChannel,
} from './decision/channel-and-tone.js';
import { isGroupOutreachTrigger, routeToGroupOutreach } from './decision/group-routing.js';
import {
  createDefaultUserOutreachState,
  enqueueOnboardingTriggersForUser,
  hydrateOutreachUserState,
  markOnboardingCheckInSentHelper,
  persistOutreachUserState,
} from './decision/user-state-helpers.js';

export type {
  OutreachTriggerType,
  OutreachPriority,
  OutreachTrigger,
  OutreachDecision,
  UserOutreachState,
  DecisionEngineConfig,
} from './decision-engine-types.js';

import type {
  DecisionEngineConfig,
  OutreachDecision,
  OutreachTrigger,
  UserOutreachState,
} from './decision-engine-types.js';

const userStateStore = new Map<string, UserOutreachState>();
const pendingTriggers = new Map<string, OutreachTrigger[]>();
const log = getLogger().child({ service: 'outreach-decision-engine' });

class OutreachDecisionEngine extends EventEmitter {
  private config: DecisionEngineConfig;
  private intervalId: (() => void) | null = null;
  private running = false;

  constructor(config: Partial<DecisionEngineConfig> = {}) {
    super();
    this.config = { ...DEFAULT_DECISION_ENGINE_CONFIG, ...config };
    log.info({ config: this.config }, '🧠 Outreach Decision Engine created');
  }

  start(): void {
    if (this.running) {
      log.warn('Decision engine already running');
      return;
    }
    this.running = true;
    log.info('🧠 Outreach Decision Engine started');
    this.intervalId = registerInterval(
      'outreach-decision-engine-triggers',
      () => {
        void this.processPendingTriggers();
      },
      this.config.checkIntervalMs
    );
  }

  stop(): void {
    clearNamedInterval('outreach-decision-engine-triggers');
    this.intervalId = null;
    this.running = false;
    log.info('🧠 Outreach Decision Engine stopped');
  }

  addTrigger(trigger: Omit<OutreachTrigger, 'id' | 'createdAt'>): string {
    const id = `trigger_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (abuseHoldNow({ userId: trigger.userId })) return id;
    const fullTrigger: OutreachTrigger = { ...trigger, id, createdAt: new Date() };

    const userTriggers = pendingTriggers.get(trigger.userId) ?? [];
    userTriggers.push(fullTrigger);
    pendingTriggers.set(trigger.userId, userTriggers);
    saveTrigger(fullTrigger, trigger.suggestedTime).catch((err: unknown) => {
      log.debug({ err, triggerId: id }, 'Failed to persist trigger (non-fatal)');
    });

    log.info(
      { triggerId: id, userId: trigger.userId, type: trigger.type, priority: trigger.priority },
      '📥 Outreach trigger added'
    );
    this.emit('trigger-added', fullTrigger);

    if (trigger.priority === 'urgent') {
      void this.processTrigger(fullTrigger);
    }
    return id;
  }

  cancelTrigger(triggerId: string): boolean {
    for (const [userId, triggers] of pendingTriggers.entries()) {
      const index = triggers.findIndex((t) => t.id === triggerId);
      if (index >= 0) {
        triggers.splice(index, 1);
        pendingTriggers.set(userId, triggers);
        log.info({ triggerId, userId }, '❌ Trigger cancelled');
        return true;
      }
    }
    return false;
  }

  getPendingTriggers(userId: string): OutreachTrigger[] {
    return pendingTriggers.get(userId) ?? [];
  }

  getTrigger(triggerId: string): OutreachTrigger | undefined {
    for (const triggers of pendingTriggers.values()) {
      const found = triggers.find((t) => t.id === triggerId);
      if (found) return found;
    }
    return undefined;
  }

  async checkOnboardingTriggers(userId: string): Promise<string[]> {
    return enqueueOnboardingTriggersForUser(userId, (t) => this.addTrigger(t));
  }

  markOnboardingCheckInSent(
    userId: string,
    checkInType: CheckInType,
    responseReceived = false
  ): void {
    markOnboardingCheckInSentHelper(userId, checkInType, responseReceived);
  }

  getUserState(userId: string): UserOutreachState {
    let state = userStateStore.get(userId);
    if (!state) {
      state = createDefaultUserOutreachState(userId, this.config);
      userStateStore.set(userId, state);
      this.loadUserStateFromFirestore(userId).catch((e: unknown) => {
        log.debug({ error: String(e), userId }, 'Firestore state load failed (using defaults)');
      });
    }
    return state;
  }

  async loadUserStateFromFirestore(userId: string): Promise<UserOutreachState> {
    const merged = await hydrateOutreachUserState(userStateStore, userId, this.config);
    return merged ?? this.getUserState(userId);
  }

  updateUserState(userId: string, updates: Partial<UserOutreachState>): void {
    const updated = { ...this.getUserState(userId), ...updates };
    userStateStore.set(userId, updated);
    persistOutreachUserState(userId, updated);
    log.debug({ userId, updates }, 'User outreach state updated');
  }

  updateUserPreferences(
    userId: string,
    preferences: Partial<UserOutreachState['preferences']>
  ): void {
    const state = this.getUserState(userId);
    state.preferences = { ...state.preferences, ...preferences };
    userStateStore.set(userId, state);
    persistOutreachUserState(userId, state);
    log.info({ userId, preferences }, '⚙️ User outreach preferences updated');
  }

  updateUserContext(userId: string, context: Partial<UserOutreachState['context']>): void {
    const state = this.getUserState(userId);
    state.context = { ...state.context, ...context };
    userStateStore.set(userId, state);
    persistOutreachUserState(userId, state);
  }

  recordOutreach(userId: string): void {
    const state = this.getUserState(userId);
    const now = new Date();
    if (state.counters.lastOutreachDate) {
      const lastDate = new Date(state.counters.lastOutreachDate);
      if (lastDate.toDateString() !== now.toDateString()) {
        state.counters.outreachToday = 0;
      }
    }
    state.counters.outreachToday++;
    state.counters.outreachThisWeek++;
    state.counters.lastOutreachDate = now;
    userStateStore.set(userId, state);
    persistOutreachUserState(userId, state);
  }

  private async processPendingTriggers(): Promise<void> {
    const now = new Date();
    const entries = Array.from(pendingTriggers.entries());
    await entries.reduce(async (chain, [userId, triggers]) => {
      await chain;
      await this.processUserTriggers(userId, triggers, now);
    }, Promise.resolve());
  }

  private async processUserTriggers(
    userId: string,
    triggers: OutreachTrigger[],
    now: Date
  ): Promise<void> {
    const readyTriggers = triggers.filter((t) => {
      if (t.expiresAt && t.expiresAt < now) return false;
      if (t.suggestedTime && t.suggestedTime > now) return false;
      return true;
    });

    await readyTriggers.reduce(async (chain, trigger) => {
      await chain;
      await this.processTrigger(trigger);
    }, Promise.resolve());

    const remaining = triggers.filter((t) => {
      if (t.expiresAt && t.expiresAt < now) return false;
      return !readyTriggers.includes(t);
    });

    if (remaining.length > 0) {
      pendingTriggers.set(userId, remaining);
    } else {
      pendingTriggers.delete(userId);
    }
  }

  private async checkSuppressionOrLimits(
    trigger: OutreachTrigger,
    state: UserOutreachState,
    now: Date
  ): Promise<OutreachDecision | null> {
    if (!state.outreachEnabled) {
      return this.createDecision(trigger, 'skip', 'Outreach disabled for user');
    }
    try {
      const suppression = await getRedisCache().isOutreachSuppressed(trigger.userId);
      if (suppression.suppressed) {
        const deferTime = new Date(Date.now() + 30 * 60 * 1000);
        return this.createDecision(
          trigger,
          'defer',
          `Session suppression: ${suppression.reason || 'user in/recently in session'}`,
          deferTime
        );
      }
    } catch (redisErr) {
      log.debug({ error: String(redisErr) }, 'Redis suppression check failed (proceeding)');
    }
    if (state.counters.outreachToday >= state.preferences.maxPerDay) {
      return this.createDecision(trigger, 'defer', 'Daily limit reached', getNextDay(now));
    }
    if (state.counters.outreachThisWeek >= state.preferences.maxPerWeek) {
      return this.createDecision(trigger, 'defer', 'Weekly limit reached', getNextWeek(now));
    }
    return null;
  }

  private async processTrigger(trigger: OutreachTrigger): Promise<OutreachDecision> {
    const state = this.getUserState(trigger.userId);
    const now = new Date();
    log.debug(
      { triggerId: trigger.id, userId: trigger.userId, type: trigger.type },
      'Processing trigger'
    );

    const blocked = await this.checkSuppressionOrLimits(trigger, state, now);
    if (blocked) return blocked;

    if (isGroupOutreachTrigger(trigger, state)) {
      await routeToGroupOutreach(trigger, state);
      this.recordOutreach(trigger.userId);
      return { trigger, decision: 'send', decidedAt: now };
    }

    const timingDecision = await evaluateTimingWindow(state, trigger, now);
    if (timingDecision.defer) {
      return this.createDecision(
        trigger,
        'defer',
        timingDecision.reason || 'Timing not optimal',
        timingDecision.deferUntil
      );
    }

    const persona =
      trigger.suggestedPersona ??
      (selectPersonaForOutreach(
        trigger.type,
        trigger.lastPersona ?? state.lastPersona,
        trigger.wasRecentConversation
      ) as AgentId);

    const channel = selectOutreachChannel(this.config, trigger, state);
    if (!channel) {
      return this.createDecision(trigger, 'skip', 'No suitable channel available');
    }

    const context = buildOutreachContext(trigger, state);
    const tone = determineOutreachTone(trigger);
    const generatedMessage = generateOutreach(persona, context, channel, tone);

    const decision: OutreachDecision = {
      trigger,
      decision: 'send',
      decidedAt: now,
      persona,
      channel,
      scheduledFor: now,
      generatedMessage,
    };

    recordDecisionToHistory(trigger.userId, decision);
    this.recordOutreach(trigger.userId);
    this.emit('outreach-ready', decision);
    log.info(
      { triggerId: trigger.id, userId: trigger.userId, persona, channel, type: trigger.type },
      '📤 Outreach decision: SEND'
    );
    return decision;
  }

  private createDecision(
    trigger: OutreachTrigger,
    decision: 'skip' | 'defer',
    reason: string,
    deferUntil?: Date
  ): OutreachDecision {
    const result: OutreachDecision = {
      trigger,
      decision,
      decidedAt: new Date(),
      skipReason: decision === 'skip' ? reason : undefined,
      deferUntil: decision === 'defer' ? deferUntil : undefined,
    };
    recordDecisionToHistory(trigger.userId, result);
    log.debug(
      { triggerId: trigger.id, decision, reason, deferUntil: deferUntil?.toISOString() },
      `Outreach decision: ${decision.toUpperCase()}`
    );
    return result;
  }

  getOutreachHistory(userId: string, limit = 20): OutreachDecision[] {
    return getHistoryFromMetrics(userId, limit);
  }

  async loadOutreachHistoryFromFirestore(userId: string, limit = 50): Promise<OutreachDecision[]> {
    return loadHistoryFromFirestore(userId, limit);
  }

  getAnalytics(userId: string): ReturnType<typeof getAnalyticsFromMetrics> {
    return getAnalyticsFromMetrics(userId);
  }

  clearUserData(userId: string): void {
    userStateStore.delete(userId);
    pendingTriggers.delete(userId);
    clearHistoryFromMetrics(userId);
    import('./firestore-persistence.js')
      .then(({ deleteAllUserOutreachData }) => {
        deleteAllUserOutreachData(userId).catch((err: unknown) => {
          log.warn(
            { userId, error: String(err) },
            'Failed to delete user outreach data from Firestore'
          );
        });
      })
      .catch((err: unknown) => {
        log.warn({ userId, error: String(err) }, 'Failed to import firestore-persistence module');
      });
    log.info({ userId }, 'Cleared all outreach data for user');
  }

  async loadUserTriggersFromFirestore(userId: string): Promise<OutreachTrigger[]> {
    const triggers = await loadPendingTriggers(userId);
    if (triggers.length > 0) pendingTriggers.set(userId, triggers);
    return triggers;
  }

  resetWeeklyCounters(): void {
    for (const [userId, state] of userStateStore.entries()) {
      state.counters.outreachThisWeek = 0;
      userStateStore.set(userId, state);
    }
    log.info('Reset weekly outreach counters for all users');
  }

  getAllUserIds(): string[] {
    return Array.from(userStateStore.keys());
  }

  pruneHistory(userId: string, cutoffDate: Date): number {
    return pruneHistoryFromMetrics(userId, cutoffDate);
  }

  clearUserState(userId: string): void {
    this.clearUserData(userId);
  }
}

let engineInstance: OutreachDecisionEngine | null = null;

export function getOutreachDecisionEngine(
  config?: Partial<DecisionEngineConfig>
): OutreachDecisionEngine {
  if (!engineInstance) {
    engineInstance = new OutreachDecisionEngine(config);
  }
  return engineInstance;
}

export function startOutreachDecisionEngine(
  config?: Partial<DecisionEngineConfig>
): OutreachDecisionEngine {
  const engine = getOutreachDecisionEngine(config);
  engine.start();
  return engine;
}

export function stopOutreachDecisionEngine(): void {
  if (engineInstance) {
    engineInstance.stop();
  }
}

export { OutreachDecisionEngine };

export default {
  getOutreachDecisionEngine,
  startOutreachDecisionEngine,
  stopOutreachDecisionEngine,
};
