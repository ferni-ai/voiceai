/**
 * Ferni Milestones Event Tracking & Progress Evaluation
 *
 * @module ferni-milestones/tracker
 */

import { isNoStreaksOn } from '../../config/no-streaks.js';
import * as placement from '../milestone-placement.js';
import { PERSONA_MILESTONE_MAP } from './definitions.js';
import type { Milestone, MilestoneProgress, MilestoneType } from './types.js';

export interface MilestoneTrackerDeps {
  getMilestones: () => Milestone[];
  getProgress: () => MilestoneProgress;
  checkAndCelebrate: (milestoneId: MilestoneType) => void;
  updateMilestoneProgress: (milestoneId: MilestoneType, currentProgress: number) => void;
  sendMilestoneOutreach: (milestone: Milestone) => void;
  saveState: () => void;
}

const CELEBRATION_WORDS = [
  'excited',
  'amazing',
  'great news',
  'good news',
  'got the job',
  'promotion',
  'engaged',
  'pregnant',
  'won',
  'passed',
  'accepted',
];

const VULNERABLE_WORDS = [
  'scared',
  'afraid',
  'anxious',
  'depressed',
  'struggling',
  'hard time',
  'difficult',
  'lost',
  'confused',
  'hurt',
  'pain',
];

export function setupMilestoneEventListeners(deps: MilestoneTrackerDeps): void {
  // Track conversation starts
  window.addEventListener('ferni:connection-state', ((e: CustomEvent<{ state?: string }>) => {
    placement.noteConnectionState(e.detail?.state);
    if (e.detail?.state === 'connected') {
      trackConversationStart(deps);
    }
  }) as EventListener);

  // Track conversation ends (for duration)
  window.addEventListener('ferni:conversation-end', ((
    e: CustomEvent<{ durationMinutes?: number }>
  ) => {
    const duration = e.detail?.durationMinutes ?? 0;
    trackConversationEnd(deps, duration);
  }) as EventListener);

  // Track persona changes
  window.addEventListener('ferni:switch-persona', ((
    e: CustomEvent<{ personaId?: string; persona?: string }>
  ) => {
    const personaId = e.detail?.personaId ?? e.detail?.persona;
    if (personaId) {
      trackPersonaUse(deps, personaId);
    }
  }) as EventListener);

  // Track handoffs
  window.addEventListener('ferni:handoff-complete', () => {
    trackNaturalHandoff(deps);
  });

  // Track theme changes (theme system dispatches 'themechange')
  window.addEventListener('themechange', ((e: CustomEvent<{ theme?: string }>) => {
    const theme = e.detail?.theme;
    if (theme) {
      trackThemeUse(deps, theme);
    }
  }) as EventListener);

  // Track transcript for sweet moments
  window.addEventListener('ferni:transcript', ((
    e: CustomEvent<{ type?: string; text?: string; isFinal?: boolean }>
  ) => {
    const { type, text, isFinal } = e.detail ?? {};
    if (type === 'user' && isFinal && typeof text === 'string' && text) {
      analyzeTranscript(deps, text);
    }
  }) as EventListener);

  // Track easter eggs from the easter eggs system
  window.addEventListener('ferni:achievement-unlocked', ((e: CustomEvent<{ id?: string }>) => {
    const id = e.detail?.id;
    if (id) {
      trackEasterEgg(deps, id);
    }
  }) as EventListener);
}

function trackConversationStart(deps: MilestoneTrackerDeps): void {
  const milestones = deps.getMilestones();
  const progress = deps.getProgress();
  // Email/SMS the server hasn't confirmed yet (e.g. it said not-reached on the call that crossed
  // the threshold) gets another try, for a week; older ones are never re-sent from here
  milestones
    .filter(
      (m) => m.celebrated && !m.outreachDone && Date.now() - (m.celebratedAt ?? 0) < 7 * 864e5
    )
    .forEach(deps.sendMilestoneOutreach);
  const now = new Date();
  const today = now.toISOString().split('T')[0] ?? '';

  // First conversation ever? - This is special!
  if (!progress.firstConversation) {
    progress.firstConversation = true;
    // First-hello gets special treatment (handled in celebration display)
    deps.checkAndCelebrate('first-hello');
  }

  // Track conversation days
  if (today && !progress.conversationDays.includes(today)) {
    progress.conversationDays.push(today);
    updateStreaks(deps);
  }

  // No milestones for when or how long someone talks: Ferni doesn't comment on
  // the hour, the weekday or the length of a call.
  progress.totalConversations++;

  // Check conversation count milestones
  deps.updateMilestoneProgress('fifty-talks', progress.totalConversations);
  deps.updateMilestoneProgress('hundred-conversations', progress.totalConversations);

  // Welcome back check (7+ days since last conversation)
  if (progress.lastConversationDate) {
    const lastDate = new Date(progress.lastConversationDate);
    const daysSince = Math.floor((Date.now() - lastDate.getTime()) / (1000 * 60 * 60 * 24));
    if (daysSince >= 7) {
      deps.checkAndCelebrate('welcome-back');
    }
  }

  progress.lastConversationDate = today;
  deps.saveState();
}

function trackConversationEnd(deps: MilestoneTrackerDeps, _durationMinutes: number): void {
  const progress = deps.getProgress();
  // Consistent check-ins
  deps.updateMilestoneProgress('consistent', progress.totalConversations);

  deps.saveState();
}

function updateStreaks(deps: MilestoneTrackerDeps): void {
  const progress = deps.getProgress();
  const days = progress.conversationDays.sort();
  let streak = 1;
  let maxStreak = 1;

  for (let i = days.length - 1; i > 0; i--) {
    const currentDay = days[i];
    const previousDay = days[i - 1];
    if (!currentDay || !previousDay) continue;

    const current = new Date(currentDay);
    const previous = new Date(previousDay);
    const diffDays = Math.floor((current.getTime() - previous.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays === 1) {
      streak++;
      maxStreak = Math.max(maxStreak, streak);
    } else {
      break;
    }
  }

  progress.currentStreak = streak;
  progress.longestStreak = Math.max(progress.longestStreak, streak);

  if (!isNoStreaksOn() && streak >= 7) deps.checkAndCelebrate('streak-7'); // off under VITE_NO_STREAKS
  if (!isNoStreaksOn() && streak >= 30) deps.checkAndCelebrate('streak-30');

  // Check total days - tracking every milestone of our relationship
  const totalDays = progress.conversationDays.length;
  deps.updateMilestoneProgress('week-together', totalDays);
  deps.updateMilestoneProgress('month-of-growth', totalDays);
  deps.updateMilestoneProgress('three-month', totalDays);
  deps.updateMilestoneProgress('six-month', totalDays);
  deps.updateMilestoneProgress('one-year', totalDays);
}

function trackPersonaUse(deps: MilestoneTrackerDeps, personaId: string): void {
  const progress = deps.getProgress();
  progress.personasUsed.add(personaId);

  // Track conversations per persona
  progress.personaConversations[personaId] = (progress.personaConversations[personaId] ?? 0) + 1;
  const personaCount = progress.personaConversations[personaId] ?? 0;

  // Full circle - all personas
  deps.updateMilestoneProgress('full-circle', progress.personasUsed.size);

  // Found your person - 10+ with one persona
  const maxConversations = Math.max(...Object.values(progress.personaConversations));
  deps.updateMilestoneProgress('found-your-person', maxConversations);

  // Individual persona bonds - Better than human: we notice which minds you connect with
  const personaMilestone = PERSONA_MILESTONE_MAP[personaId.toLowerCase()];
  if (personaMilestone) {
    deps.updateMilestoneProgress(personaMilestone, personaCount);
  }

  deps.saveState();
}

function trackNaturalHandoff(deps: MilestoneTrackerDeps): void {
  deps.getProgress().naturalHandoffs++;
  deps.checkAndCelebrate('team-player');
  deps.saveState();
}

function trackThemeUse(deps: MilestoneTrackerDeps, theme: string): void {
  const progress = deps.getProgress();
  progress.themesUsed.add(theme);
  deps.updateMilestoneProgress('theme-seeker', progress.themesUsed.size);
  deps.saveState();
}

function trackEasterEgg(deps: MilestoneTrackerDeps, eggId: string): void {
  const progress = deps.getProgress();
  progress.easterEggsFound.add(eggId);
  deps.updateMilestoneProgress('explorer', progress.easterEggsFound.size);
  deps.updateMilestoneProgress('secret-keeper', progress.easterEggsFound.size);
  deps.saveState();
}

function analyzeTranscript(deps: MilestoneTrackerDeps, transcript: string): void {
  const progress = deps.getProgress();
  const text = transcript.toLowerCase();

  // Thank you tracking
  if (text.includes('thank') || text.includes('appreciate') || text.includes('grateful')) {
    progress.thankYouCount++;
    deps.updateMilestoneProgress('gratitude', progress.thankYouCount);
  }

  // Celebration detection (simplified - could be enhanced with AI)
  if (CELEBRATION_WORDS.some((word) => text.includes(word))) {
    progress.celebrationsShared++;
    deps.checkAndCelebrate('celebration');
  }

  // Vulnerability detection (simplified)
  if (VULNERABLE_WORDS.some((word) => text.includes(word))) {
    progress.vulnerableMoments++;
    if (progress.vulnerableMoments >= 3) {
      deps.checkAndCelebrate('brave');
    }
  }

  deps.saveState();
}
