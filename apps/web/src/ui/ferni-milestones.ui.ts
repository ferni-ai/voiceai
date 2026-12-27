/**
 * Ferni Milestones - Warm Achievement & Relationship Celebrations
 *
 * Thin facade orchestrating milestone state, sync, outreach, and celebration
 * queuing, delegating definitions, persistence, tracking, and verbatim display
 * styles to ./ferni-milestones/.
 *
 * @module ferni-milestones.ui
 */

import { t } from '../i18n/index.js';
import { outreachService } from '../services/outreach.service.js';
import {
  applySyncedMilestones,
  putMilestone,
  syncMilestones,
  toSyncedMilestoneRecords,
} from '../services/milestones-sync.service.js';
import { showNotification } from '../services/push-notifications.service.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import { crisisAffectAllows, onCrisisHoldStart } from './face/crisis-face-hold.js';
import * as placement from './milestone-placement.js';
import { showMilestoneCelebration } from './ferni-milestones/celebration-display.js';
import { EMAIL_MILESTONES, MILESTONES, NOTIFY_MILESTONES } from './ferni-milestones/definitions.js';
import {
  clearMilestoneStorage,
  loadMilestoneState,
  saveMilestoneState,
} from './ferni-milestones/storage.js';
import { setupMilestoneEventListeners } from './ferni-milestones/tracker.js';
import {
  createDefaultProgress,
  type Milestone,
  type MilestoneCssTokens,
  type MilestoneProgress,
  type MilestoneType,
} from './ferni-milestones/types.js';

export type { MilestoneType };

const log = createLogger('FerniMilestones');

// FIX BUG: Track all setTimeout calls for proper cleanup
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

const MILESTONE_CSS_TOKENS: MilestoneCssTokens = {
  accentRelationship: 'var(--persona-primary, #4a6741)',
  accentTeam: 'var(--color-peter, #3a6b73)',
  accentConversation: 'var(--color-alex, #5a6b8a)',
  accentDiscovery: 'var(--color-maya, #a67a6a)',
  accentSweet: 'var(--color-nayan, #b8956a)',
  glowFallback: 'rgba(74, 103, 65, 0.15)',
  glowDuration: '2s',
  contentBg: 'var(--color-background-elevated, #faf8f5)',
  contentShadow: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.08)',
  msgColor: 'var(--color-text-primary, #2c2520)',
  subColor: 'var(--color-text-muted, #a89b8c)',
  darkContentBg: 'var(--color-background-elevated, #352e28)',
  darkMsgColor: 'var(--color-text-primary, #faf6f0)',
  darkSubColor: 'var(--color-text-secondary, #e8e2da)',
};

let milestones: Milestone[] = [];
let progress: MilestoneProgress = createDefaultProgress();
let isInitialized = false;
const celebrationQueue: Milestone[] = [];
onCrisisHoldStart(() => celebrationQueue.splice(0)); // queued before a crisis hold: dropped as it starts
let isCelebrating = false;

function cleanupOrphanedElements(): void {
  document.querySelectorAll('.ferni-milestone-toast').forEach((el) => el.remove());
  document.querySelectorAll('.ferni-milestone-celebration').forEach((el) => el.remove());
}

function saveState(): void {
  saveMilestoneState(milestones, progress);
}

function loadState(): void {
  const loaded = loadMilestoneState(progress);
  milestones = loaded.milestones;
  progress = loaded.progress;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => trackedTimeout(resolve, ms));
}

export function initFerniMilestones(): void {
  if (isInitialized) return;
  cleanupOrphanedElements();
  loadState();
  setupMilestoneEventListeners({
    getMilestones: () => milestones,
    getProgress: () => progress,
    checkAndCelebrate,
    updateMilestoneProgress,
    sendMilestoneOutreach,
    saveState,
  });
  isInitialized = true;
  void syncMilestonesFromServer();
  log.info('Ferni Milestones initialized');
}

/** Sync local milestone cache with Firestore when signed in and capability-enabled. */
export async function syncMilestonesFromServer(): Promise<void> {
  if (milestones.length === 0) loadState();
  const merged = await syncMilestones(toSyncedMilestoneRecords(milestones));
  if (merged && applySyncedMilestones(milestones, merged)) {
    saveState();
  }
}

function updateMilestoneProgress(milestoneId: MilestoneType, currentProgress: number): void {
  const milestone = milestones.find((m) => m.id === milestoneId);
  if (!milestone || milestone.celebrated) return;
  milestone.progress = currentProgress;
  if (milestone.target && currentProgress >= milestone.target) {
    checkAndCelebrate(milestoneId);
  }
}

function checkAndCelebrate(milestoneId: MilestoneType): void {
  const milestone = milestones.find((m) => m.id === milestoneId);
  if (!milestone || milestone.celebrated) return;

  milestone.celebrated = true;
  milestone.celebratedAt = Date.now();
  // Crossed during a crisis hold: dropped, so it never celebrates, then or later
  if (crisisAffectAllows('celebration')) {
    celebrationQueue.push(milestone);
    processQueue();
    window.dispatchEvent(new CustomEvent('ferni:milestone-celebrated', { detail: { milestone } }));
  }

  sendMilestoneNotification(milestone);
  sendMilestoneOutreach(milestone);

  saveState();
  void putMilestone({
    id: milestone.id,
    unlockedAt: milestone.celebratedAt,
    celebrated: true,
    celebratedAt: milestone.celebratedAt,
    ...(milestone.progress !== undefined && { progress: milestone.progress }),
  });
  log.info('Milestone celebrated:', milestoneId);
}

function sendMilestoneOutreach(milestone: Milestone): void {
  if (!EMAIL_MILESTONES.has(milestone.id)) return;
  outreachService
    .sendMilestoneCelebration({
      milestoneId: milestone.id,
      milestoneName: t(milestone.name),
      milestoneMessage: t(milestone.message),
    })
    .then((result) => {
      if (!result.sent && result.reason !== 'already-sent') return; // retried next call
      milestone.outreachDone = true;
      saveState();
    })
    .catch((error) => {
      log.warn('Failed to send milestone outreach:', error);
    });
}

function sendMilestoneNotification(milestone: Milestone): void {
  if (!NOTIFY_MILESTONES.has(milestone.id)) return;
  if (document.visibilityState === 'visible') return;

  showNotification({
    id: `milestone-${milestone.id}-${Date.now()}`,
    type: 'streak_milestone',
    title: t(milestone.name),
    body: t(milestone.message),
    sound: true,
    data: { milestoneId: milestone.id },
  }).catch(() => {
    // Notification permission not granted - that's ok
  });
}

function processQueue(): void {
  if (!crisisAffectAllows('celebration')) celebrationQueue.length = 0; // queued before the hold: dropped
  if (isCelebrating || celebrationQueue.length === 0) return;

  const holdMs = placement.celebrationHoldMs();
  if (holdMs > 0) {
    trackedTimeout(processQueue, holdMs);
    return;
  }

  isCelebrating = true;
  const milestone = celebrationQueue.shift()!;

  void showMilestoneCelebration(milestone, MILESTONE_CSS_TOKENS, sleep).then(() => {
    isCelebrating = false;
    trackedTimeout(processQueue, 2000);
  });
}

export function getMilestones(): Milestone[] {
  return milestones.map((m) => ({ ...m }));
}

export function getCelebratedCount(): number {
  return milestones.filter((m) => m.celebrated).length;
}

export function getTotalMilestonesCount(): number {
  return milestones.length;
}

export function getProgress(): MilestoneProgress {
  return { ...progress };
}

export function triggerMilestone(milestoneId: MilestoneType): void {
  const milestone = milestones.find((m) => m.id === milestoneId);
  if (milestone && !milestone.celebrated) {
    checkAndCelebrate(milestoneId);
  }
}

export function resetMilestones(): void {
  milestones = MILESTONES.map((m) => ({ ...m }));
  progress = createDefaultProgress();
  clearMilestoneStorage();
  log.info('Milestones reset');
}

export const ferniMilestones = {
  init: initFerniMilestones,
  syncFromServer: syncMilestonesFromServer,
  getMilestones,
  getCelebratedCount,
  getTotalMilestonesCount,
  getProgress,
  triggerMilestone,
  resetMilestones,
};

export default ferniMilestones;
