/**
 * Ferni Milestones Celebration Display & Verbatim Styles
 *
 * @module ferni-milestones/celebration-display
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { haptics } from '../../utils/haptics.js';
import { celebrationsUI } from '../celebrations.ui.js';
import { getCategoryIcon } from '../ferni-milestone-icons.js';
import { ferniMoments } from '../ferni-moments.ui.js';
import * as placement from '../milestone-placement.js';
import { isToastRegionEnabled } from '../overlay/toast-flag.js';
import { showToast } from '../overlay/toast-region.js';
import { soundUI } from '../sound.ui.js';
import { BIG_MILESTONES, MILESTONE_EXPRESSION_MAP } from './definitions.js';
import { injectMilestoneStyles } from './styles.js';
import type { Milestone, MilestoneCssTokens } from './types.js';

const AVATAR_REACTIONS: Record<string, Keyframe[]> = {
  relationship: [
    { transform: 'scale(1)' },
    { transform: 'scale(1.1) translateY(-5px)' },
    { transform: 'scale(1.05)' },
    { transform: 'scale(1)' },
  ],
  team: [
    { transform: 'rotate(0deg)' },
    { transform: 'rotate(-5deg)' },
    { transform: 'rotate(5deg)' },
    { transform: 'rotate(0deg)' },
  ],
  conversation: [
    { transform: 'scale(1)' },
    { transform: 'scale(1.05) translateY(-3px)' },
    { transform: 'scale(1)' },
  ],
  discovery: [
    { transform: 'scale(1) rotate(0deg)' },
    { transform: 'scale(1.08) rotate(-3deg)' },
    { transform: 'scale(1.08) rotate(3deg)' },
    { transform: 'scale(1.05) rotate(-1deg)' },
    { transform: 'scale(1) rotate(0deg)' },
  ],
  sweet: [
    { transform: 'scale(1)' },
    { transform: 'scale(1.08)' },
    { transform: 'scale(1.04)' },
    { transform: 'scale(1.06)' },
    { transform: 'scale(1)' },
  ],
};

export async function showMilestoneCelebration(
  milestone: Milestone,
  tokens: MilestoneCssTokens,
  sleep: (ms: number) => Promise<void>
): Promise<void> {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const inToastRegion = isToastRegionEnabled();
  if (inToastRegion) {
    // Shown (and announced) under Reduce Motion too; only the flourishes below are skipped.
    const message = t(milestone.message);
    const subtitle = milestone.subtitle ? t(milestone.subtitle) : '';
    showToast(
      subtitle
        ? { kind: 'achievement', title: message, message: subtitle }
        : { kind: 'achievement', message }
    );
  }

  // Check reduced motion
  if (reducedMotion) {
    return;
  }

  // Determine celebration intensity - these deserve extra celebration
  const isBigMilestone = BIG_MILESTONES.has(milestone.id);

  // Play appropriate sound
  if (isBigMilestone) {
    soundUI.play('celebrate');
    // Big win deserves big haptics
    haptics.bigWin();
  } else {
    soundUI.play('success');
    // Small win - gentle celebration haptic
    haptics.smallWin();
  }

  // Trigger Ferni Moment expression based on category
  triggerMilestoneExpression(milestone, isBigMilestone);

  // Avatar reaction based on category
  triggerAvatarReaction(milestone.category);

  if (inToastRegion) return;

  // Create the celebration display, above the call controls (never over them)
  const display = createCelebrationDisplay(milestone, tokens);
  placement.placeMilestoneCard(display);

  // Animate in
  await animateCelebrationIn(display, sleep);

  // Hold
  await sleep(4000);

  // Animate out
  await animateCelebrationOut(display, sleep);

  display.remove();
}

function triggerMilestoneExpression(milestone: Milestone, isBig: boolean): void {
  const expressionId = MILESTONE_EXPRESSION_MAP[milestone.id];

  if (expressionId) {
    // For big milestones, use the special celebration expression
    if (isBig) {
      ferniMoments.play('celebration');
    } else {
      ferniMoments.play(expressionId as Parameters<typeof ferniMoments.play>[0]);
    }
  }
}

function createCelebrationDisplay(milestone: Milestone, tokens: MilestoneCssTokens): HTMLElement {
  const display = document.createElement('div');
  display.className = 'ferni-milestone';
  display.setAttribute('role', 'status');
  display.setAttribute('aria-live', 'polite');

  // Category-specific accent color
  const accentColors: Record<string, string> = {
    relationship: tokens.accentRelationship,
    team: tokens.accentTeam,
    conversation: tokens.accentConversation,
    discovery: tokens.accentDiscovery,
    sweet: tokens.accentSweet,
  };

  const accent = accentColors[milestone.category] || 'var(--persona-primary)';
  const subtitle = milestone.subtitle ? t(milestone.subtitle) : '';
  display.innerHTML = `
    <div class="ferni-milestone__glow"></div>
    <div class="ferni-milestone__content">
      <div class="ferni-milestone__icon" style="background: ${accent}">
        ${getCategoryIcon(milestone.category)}
      </div>
      <div class="ferni-milestone__text">
        <p class="ferni-milestone__message">${t(milestone.message)}</p>
        ${subtitle ? `<p class="ferni-milestone__subtitle">${subtitle}</p>` : ''}
      </div>
    </div>
  `;
  // Inject styles if needed
  injectMilestoneStyles(tokens);

  return display;
}

function triggerAvatarReaction(category: string): void {
  const avatar = document.querySelector('#coachAvatar, .coach-avatar, [data-avatar]');
  if (!avatar || !(avatar instanceof HTMLElement)) return;

  // Warm glow effect
  celebrationsUI.warmthGlow({ intensity: 'warm' });

  const keyframes = AVATAR_REACTIONS[category] ?? AVATAR_REACTIONS.relationship;
  if (!keyframes) return;

  avatar.animate(keyframes, {
    duration: DURATION.CELEBRATION,
    easing: EASING.SPRING,
  });
}

async function animateCelebrationIn(
  display: HTMLElement,
  sleep: (ms: number) => Promise<void>
): Promise<void> {
  display.style.opacity = '0';
  display.style.transform = 'translateY(20px) scale(0.95)';

  await sleep(50);

  display.style.transition = `all ${DURATION.DELIBERATE}ms ${EASING.SPRING}`;
  display.style.opacity = '1';
  display.style.transform = 'translateY(0) scale(1)';

  await sleep(DURATION.DELIBERATE);
}

async function animateCelebrationOut(
  display: HTMLElement,
  sleep: (ms: number) => Promise<void>
): Promise<void> {
  display.style.transition = `all ${DURATION.SLOW}ms ${EASING.GENTLE}`;
  display.style.opacity = '0';
  display.style.transform = 'translateY(-10px) scale(0.98)';

  await sleep(DURATION.SLOW);
}
