/**
 * Character-level reactions and warmth sparkle effects for Ferni Expressions UI.
 *
 * @module ui/ferni-expressions/reactions
 */

import { DURATION } from '../../config/animation-constants.js';
import { gsap } from '../../utils/gsap-setup.js';
import { crisisAffectAllows } from '../face/crisis-face-hold.js';
import type { EmotionalExpression, FerniExpressionsCssTokens } from './types.js';

const toSeconds = (ms: number): number => ms / 1000;

export interface ReactionDeps {
  setExpression: (expression: EmotionalExpression, duration?: number, hold?: number) => void;
  getSparkleContainer: () => HTMLElement | null;
  tokens: FerniExpressionsCssTokens;
  log: { debug: (...args: unknown[]) => void };
}

let reactionTimeline: gsap.core.Timeline | null = null;

function nextReactionTimeline(): gsap.core.Timeline {
  if (reactionTimeline) reactionTimeline.kill();
  const tl = gsap.timeline();
  reactionTimeline = tl;
  return tl;
}

export function runRealization(deps: ReactionDeps): void {
  const coachAvatar = document.getElementById('coachAvatar');
  const avatarContainer = document.querySelector('.avatar-container') as HTMLElement;
  if (!coachAvatar || !avatarContainer || !crisisAffectAllows('squash')) return;

  const tl = nextReactionTimeline();
  tl.to(avatarContainer, {
    rotation: -6,
    x: -4,
    duration: toSeconds(DURATION.FAST),
    ease: 'power2.out',
  })
    .to(avatarContainer, { rotation: -6, duration: toSeconds(DURATION.NORMAL) })
    .call(() => deps.setExpression('noticing', DURATION.FAST), [], '<+=50%')
    .to(avatarContainer, {
      rotation: 0,
      x: 0,
      scale: 1.03,
      duration: toSeconds(DURATION.FAST),
      ease: 'back.out(1.5)',
    })
    .to(avatarContainer, { scale: 1.03, duration: toSeconds(DURATION.SLOW) })
    .to(avatarContainer, {
      scale: 1,
      duration: toSeconds(DURATION.NORMAL),
      ease: 'elastic.out(1, 0.5)',
    })
    .call(() => deps.setExpression('curious', DURATION.SLOW, DURATION.CELEBRATION), []);

  deps.log.debug('Realization reaction played');
}

export function runHeldPose(
  deps: ReactionDeps,
  peakExpression: EmotionalExpression = 'happy',
  holdDuration: number = DURATION.SLOW
): void {
  const avatarContainer = document.querySelector('.avatar-container') as HTMLElement;
  if (!avatarContainer || !crisisAffectAllows('squash')) return;

  const tl = nextReactionTimeline();
  tl.to(avatarContainer, {
    scaleY: 0.94,
    scaleX: 1.04,
    y: 2,
    duration: toSeconds(DURATION.FAST),
    ease: 'power2.in',
  })
    .to(avatarContainer, {
      scaleY: 1.06,
      scaleX: 0.96,
      y: -6,
      duration: toSeconds(DURATION.FAST),
      ease: 'power2.out',
    })
    .call(() => deps.setExpression(peakExpression, DURATION.FAST), [], '<')
    .to(avatarContainer, {
      scaleY: 1.04,
      scaleX: 0.97,
      y: -5,
      duration: toSeconds(holdDuration),
      ease: 'power1.inOut',
    })
    .to(avatarContainer, {
      scaleY: 0.98,
      scaleX: 1.01,
      y: 1,
      duration: toSeconds(DURATION.NORMAL),
      ease: 'power2.in',
    })
    .to(avatarContainer, {
      scaleY: 1,
      scaleX: 1,
      y: 0,
      duration: toSeconds(DURATION.SLOW),
      ease: 'elastic.out(1, 0.6)',
    })
    .call(() => deps.setExpression('neutral', DURATION.SLOW), [], '-=0.2');

  deps.log.debug('Held pose played:', peakExpression);
}

export function runContemplation(deps: ReactionDeps, duration: number = 2000): void {
  const avatarContainer = document.querySelector('.avatar-container') as HTMLElement;
  if (!avatarContainer) return;

  if (reactionTimeline) reactionTimeline.kill();
  deps.setExpression('contemplative', DURATION.NORMAL);

  const tl = gsap.timeline();
  reactionTimeline = tl;

  tl.to(avatarContainer, {
    rotation: 4,
    x: 2,
    y: -1,
    duration: toSeconds(DURATION.MODERATE),
    ease: 'power2.out',
  })
    .to(avatarContainer, {
      rotation: 2,
      x: 4,
      duration: toSeconds(duration * 0.4),
      ease: 'sine.inOut',
    })
    .to(avatarContainer, {
      rotation: 5,
      x: 1,
      duration: toSeconds(duration * 0.3),
      ease: 'sine.inOut',
    })
    .to(avatarContainer, {
      rotation: 0,
      x: 0,
      y: 0,
      scale: 1.02,
      duration: toSeconds(DURATION.FAST),
      ease: 'back.out(1.5)',
    })
    .call(() => deps.setExpression('happy', DURATION.FAST, DURATION.SLOW), [])
    .to(avatarContainer, {
      scale: 1,
      duration: toSeconds(DURATION.NORMAL),
      ease: 'elastic.out(1, 0.7)',
    });

  deps.log.debug('Contemplation played');
}

export function runNoticing(deps: ReactionDeps, duration: number = 1200): void {
  const avatarContainer = document.querySelector('.avatar-container') as HTMLElement;
  if (!avatarContainer) return;

  if (reactionTimeline) reactionTimeline.kill();
  deps.setExpression('noticing', DURATION.FAST);

  const tl = gsap.timeline();
  reactionTimeline = tl;

  tl.to(avatarContainer, {
    rotation: -2,
    x: -1,
    scale: 1.015,
    duration: toSeconds(DURATION.NORMAL),
    ease: 'power2.out',
  })
    .to(avatarContainer, { duration: toSeconds(duration * 0.5) })
    .to(avatarContainer, {
      rotation: 0,
      x: 0,
      scale: 1,
      duration: toSeconds(DURATION.SLOW),
      ease: 'power2.out',
    })
    .call(() => deps.setExpression('empathetic', DURATION.SLOW, DURATION.SLOW), []);

  deps.log.debug('Noticing played');
}

export function runWarmthSparkle(deps: ReactionDeps): void {
  const sparkleContainer = deps.getSparkleContainer();
  if (!sparkleContainer || !crisisAffectAllows('sparkle')) return;

  sparkleContainer.innerHTML = '';

  const sparkleCount = 6;
  for (let i = 0; i < sparkleCount; i++) {
    const sparkle = document.createElement('div');
    sparkle.className = 'emotion-sparkle';

    const angle = (i / sparkleCount) * Math.PI * 2;
    const distance = 35 + Math.random() * 15;
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance;
    const size = 3 + Math.random() * 3;
    const delay = i * 0.06;

    sparkle.style.cssText = `
      position: absolute;
      left: 50%;
      top: 50%;
      width: ${size}px;
      height: ${size}px;
      background: ${deps.tokens.sparkleWarningColor};
      border-radius: 50%;
      transform: translate(-50%, -50%);
      opacity: 0;
    `;

    sparkleContainer.appendChild(sparkle);

    gsap
      .timeline()
      .to(sparkle, {
        x,
        y,
        opacity: 0.8,
        scale: 1.3,
        duration: toSeconds(DURATION.NORMAL),
        delay,
        ease: 'back.out(1.5)',
      })
      .to(sparkle, {
        opacity: 0,
        scale: 0.5,
        duration: toSeconds(DURATION.SLOW),
        ease: 'power2.in',
        onComplete: () => sparkle.remove(),
      });
  }

  deps.log.debug('Warmth sparkle triggered');
}

export function disposeReactions(): void {
  if (reactionTimeline) reactionTimeline.kill();
}
