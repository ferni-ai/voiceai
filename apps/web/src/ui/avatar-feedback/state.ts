/**
 * Avatar Feedback Shared State & Timeout Tracking
 *
 * Holds DOM references, animation handles, tracked timeouts, reduced-motion
 * preference cache, and facade-injected design tokens.
 *
 * @module avatar-feedback/state
 */

import { createLogger } from '../../utils/logger.js';
import type { AvatarFeedbackTokens } from './types.js';

export const feedbackLog = createLogger('AvatarFeedback');

export const ANIMATION_TARGET_IDLE = 'avatar-idle';
export const ANIMATION_TARGET_FEEDBACK = 'avatar-feedback';

export interface AvatarFeedbackState {
  avatar: HTMLElement | null;
  avatarContainer: HTMLElement | null;
  avatarRing: HTMLElement | null;
  connectingAnimation: Animation | null;
  dancingAnimation: Animation | null;
  dancingRingAnimation: Animation | null;
  isDancing: boolean;
  statusWhisperElement: HTMLElement | null;
  statusWhisperTimeout: ReturnType<typeof setTimeout> | null;
  lastWhisperMessage: string | null;
  currentPersonaId: string;
  personaIdleAnimation: Animation | null;
  personaIdleTimeoutId: ReturnType<typeof setTimeout> | null;
  entranceComplete: boolean;
  pendingIdleStart: boolean;
  isEating: boolean;
  dropZoneElement: HTMLElement | null;
}

export const feedbackState: AvatarFeedbackState = {
  avatar: null,
  avatarContainer: null,
  avatarRing: null,
  connectingAnimation: null,
  dancingAnimation: null,
  dancingRingAnimation: null,
  isDancing: false,
  statusWhisperElement: null,
  statusWhisperTimeout: null,
  lastWhisperMessage: null,
  currentPersonaId: 'ferni',
  personaIdleAnimation: null,
  personaIdleTimeoutId: null,
  entranceComplete: false,
  pendingIdleStart: false,
  isEating: false,
  dropZoneElement: null,
};

let activeTokens: AvatarFeedbackTokens | null = null;

export function setAvatarFeedbackTokens(tokens: AvatarFeedbackTokens): void {
  activeTokens = tokens;
}

export function getAvatarFeedbackTokens(): AvatarFeedbackTokens {
  if (!activeTokens) {
    throw new Error('AvatarFeedback tokens not configured');
  }
  return activeTokens;
}

// FIX BUG: Track all setTimeout IDs for cleanup to prevent memory leaks
const activeTimeouts: Set<ReturnType<typeof setTimeout>> = new Set();

export function trackedTimeout(callback: () => void, delay: number): ReturnType<typeof setTimeout> {
  const id = setTimeout(() => {
    activeTimeouts.delete(id);
    callback();
  }, delay);
  activeTimeouts.add(id);
  return id;
}

export function clearAllTrackedTimeouts(): void {
  for (const id of activeTimeouts) {
    clearTimeout(id);
  }
  activeTimeouts.clear();
}

// FIX BUG: Cache reduced motion preference (doesn't change during session)
let reducedMotionPreference: boolean | null = null;

export function prefersReducedMotion(): boolean {
  reducedMotionPreference ??= window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return reducedMotionPreference;
}
