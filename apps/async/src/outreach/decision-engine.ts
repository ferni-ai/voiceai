/**
 * Outreach Decision Engine
 *
 * Determines whether to deliver outreach and via which channel
 * based on user context, timing, and fatigue prevention.
 */

import type { DeliveryDecision, OutreachTrigger, UserContext } from '../types.js';
import { createLogger } from '../logger.js';

const log = createLogger('decision-engine');

// ============================================================================
// Configuration
// ============================================================================

const MAX_OUTREACH_PER_DAY = 2;
const MIN_HOURS_BETWEEN_OUTREACH = 4;
const MIN_MS_BETWEEN_OUTREACH = MIN_HOURS_BETWEEN_OUTREACH * 60 * 60 * 1000;

// Quiet hours by timezone offset from UTC
const QUIET_HOURS = {
  start: 22, // 10 PM local
  end: 8, // 8 AM local
};

// ============================================================================
// Decision Functions
// ============================================================================

function isQuietHours(timezone?: string): boolean {
  const now = new Date();
  let hour = now.getUTCHours();

  // Simple timezone offset (proper implementation would use Intl)
  if (timezone) {
    const match = timezone.match(/UTC([+-])(\d+)/);
    if (match) {
      const offset = parseInt(match[2], 10) * (match[1] === '+' ? 1 : -1);
      hour = (hour + offset + 24) % 24;
    }
  }

  return hour >= QUIET_HOURS.start || hour < QUIET_HOURS.end;
}

/**
 * Check if enough time has passed since the last outreach
 */
function isThrottled(lastOutreachAt: Date | undefined): boolean {
  if (!lastOutreachAt) {
    return false; // No previous outreach - not throttled
  }

  const timeSinceLastOutreach = Date.now() - lastOutreachAt.getTime();
  return timeSinceLastOutreach < MIN_MS_BETWEEN_OUTREACH;
}

/**
 * Calculate how many minutes until throttle expires
 */
function getThrottleRemainingMinutes(lastOutreachAt: Date): number {
  const timeSinceLastOutreach = Date.now() - lastOutreachAt.getTime();
  const remainingMs = MIN_MS_BETWEEN_OUTREACH - timeSinceLastOutreach;
  return Math.ceil(remainingMs / 60000);
}

function calculateDelay(trigger: OutreachTrigger, context: UserContext): number {
  // If suggested time is in the future, delay until then
  if (trigger.suggestedTime) {
    const delayMs = trigger.suggestedTime.getTime() - Date.now();
    if (delayMs > 0) {
      return Math.ceil(delayMs / 60000); // Convert to minutes
    }
  }

  // Delay if quiet hours
  if (isQuietHours(context.timezone)) {
    // Delay until 9 AM local
    return 60 * 9; // Simplified - delay 9 hours
  }

  // Immediate for high priority
  if (trigger.priority === 'high') {
    return 0;
  }

  // Short delay for medium, longer for low
  return trigger.priority === 'medium' ? 15 : 60;
}

function selectChannel(trigger: OutreachTrigger, context: UserContext): 'push' | 'sms' | 'email' {
  // High priority emotional support -> SMS
  if (trigger.type === 'emotional_support' && trigger.priority === 'high') {
    return 'sms';
  }

  // Check historical response rates
  const rates = context.responseRateByChannel;
  if (rates) {
    const best = Object.entries(rates).sort((a, b) => (b[1] || 0) - (a[1] || 0))[0];
    if (best && best[1] && best[1] > 0.5) {
      return best[0] as 'push' | 'sms' | 'email';
    }
  }

  // Default to push for most things
  return 'push';
}

// ============================================================================
// Main Decision Function
// ============================================================================

export function makeDeliveryDecision(
  trigger: OutreachTrigger,
  context: UserContext,
  opts: { maxOutreachPerDay?: number } = {}
): DeliveryDecision {
  log.debug({ triggerId: trigger.id, userId: context.userId }, 'Making delivery decision');

  // Check fatigue - too many recent outreaches
  const maxOutreachPerDay = opts.maxOutreachPerDay ?? MAX_OUTREACH_PER_DAY;
  if (context.recentOutreachCount >= maxOutreachPerDay) {
    return {
      shouldDeliver: false,
      channel: 'none',
      delayMinutes: 0,
      reason: `Fatigue prevention: daily outreach cap (${maxOutreachPerDay}) reached`,
    };
  }

  // Time-based throttling: enforce minimum time between outreaches
  // Exception: High priority emotional support bypasses throttling
  const bypassThrottle = trigger.type === 'emotional_support' && trigger.priority === 'high';
  if (!bypassThrottle && isThrottled(context.lastOutreachAt)) {
    const remainingMinutes = getThrottleRemainingMinutes(context.lastOutreachAt!);
    return {
      shouldDeliver: true, // Will deliver, but delayed
      channel: selectChannel(trigger, context),
      delayMinutes: remainingMinutes,
      reason: `Throttled: delaying ${remainingMinutes}m to prevent notification fatigue`,
    };
  }

  // Don't disturb users in crisis with low-priority outreach
  if (context.emotionalState === 'crisis' && trigger.priority === 'low') {
    return {
      shouldDeliver: false,
      channel: 'none',
      delayMinutes: 0,
      reason: 'User in crisis state, skipping low-priority outreach',
    };
  }

  // Celebrations can be delayed
  if (trigger.type === 'celebration') {
    return {
      shouldDeliver: true,
      channel: 'push',
      delayMinutes: calculateDelay(trigger, context),
      reason: 'Celebration - delayed for optimal timing',
    };
  }

  // Determine channel and timing
  const channel = selectChannel(trigger, context);
  const delayMinutes = calculateDelay(trigger, context);

  return {
    shouldDeliver: true,
    channel,
    delayMinutes,
    reason: `${trigger.type} via ${channel}${delayMinutes > 0 ? ` (delayed ${delayMinutes}m)` : ''}`,
  };
}
