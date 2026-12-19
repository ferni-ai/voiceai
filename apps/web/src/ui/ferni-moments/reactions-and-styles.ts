/**
 * Aura animations, avatar physics reactions, and verbatim styles for Ferni Moments UI.
 *
 * @module ferni-moments/reactions-and-styles
 */

import { DURATION } from '../../config/animation-constants.js';
import { gsap } from '../../utils/gsap-setup.js';
import { createLogger } from '../../utils/logger.js';
import { toSeconds, type MomentConfig, type MomentVisualTokens } from './types.js';

const log = createLogger('FerniMoments');

export function playAuraMoment(momentContainer: HTMLElement, config: MomentConfig): void {
  const aura = document.createElement('div');
  aura.className = `ferni-moment ferni-moment--aura ferni-moment--${config.animation}`;

  aura.style.cssText = `
    position: absolute;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    pointer-events: none;
    opacity: 0;
    transform: scale(0.8);
  `;

  momentContainer.appendChild(aura);

  const tl = gsap.timeline({
    onComplete: () => aura.remove(),
  });

  tl.to(aura, {
    opacity: 1,
    scale: 1,
    duration: toSeconds(config.duration * 0.3),
    ease: 'power2.out',
  });

  tl.to(aura, {
    scale: 1.05,
    duration: toSeconds(config.duration * 0.4),
    ease: 'power1.inOut',
  });

  tl.to(aura, {
    opacity: 0,
    scale: 1.1,
    duration: toSeconds(config.duration * 0.3),
    ease: 'power2.in',
  });
}

export function playAvatarReaction(
  reaction: NonNullable<MomentConfig['avatarReaction']>,
  duration: number,
  tokens: MomentVisualTokens
): void {
  const avatar = document.querySelector(
    '#coachAvatar, .coach-avatar, [data-avatar]'
  ) as HTMLElement;
  if (!avatar) return;

  const reactionDuration = Math.min(duration, 1500);

  switch (reaction) {
    case 'bounce':
      gsap
        .timeline()
        .to(avatar, { y: 2, duration: toSeconds(DURATION.MICRO), ease: 'power2.in' })
        .to(avatar, { y: -8, duration: toSeconds(DURATION.FAST), ease: 'power2.out' })
        .to(avatar, {
          y: 0,
          duration: toSeconds(DURATION.NORMAL),
          ease: 'elastic.out(1, 0.5)',
          clearProps: 'y',
        });
      break;

    case 'tilt':
      gsap
        .timeline()
        .to(avatar, { rotation: -5, duration: toSeconds(DURATION.NORMAL), ease: 'power2.out' })
        .to(avatar, { rotation: -5, duration: toSeconds(reactionDuration * 0.5) })
        .to(avatar, {
          rotation: 0,
          duration: toSeconds(DURATION.SLOW),
          ease: 'elastic.out(1, 0.8)',
          clearProps: 'rotation',
        });
      break;

    case 'nod':
      gsap
        .timeline()
        .to(avatar, { y: 3, duration: toSeconds(DURATION.FAST), ease: 'power2.out' })
        .to(avatar, { y: 0, duration: toSeconds(DURATION.FAST), ease: 'power2.in' })
        .to(avatar, { y: 3, duration: toSeconds(DURATION.FAST), ease: 'power2.out' })
        .to(avatar, {
          y: 0,
          duration: toSeconds(DURATION.NORMAL),
          ease: 'elastic.out(1, 0.8)',
          clearProps: 'y',
        });
      break;

    case 'shake':
      gsap
        .timeline()
        .to(avatar, { x: -3, duration: toSeconds(DURATION.MICRO), ease: 'power2.out' })
        .to(avatar, { x: 3, duration: toSeconds(DURATION.MICRO), ease: 'power2.inOut' })
        .to(avatar, { x: -2, duration: toSeconds(DURATION.MICRO), ease: 'power2.inOut' })
        .to(avatar, { x: 2, duration: toSeconds(DURATION.MICRO), ease: 'power2.inOut' })
        .to(avatar, {
          x: 0,
          duration: toSeconds(DURATION.NORMAL),
          ease: 'elastic.out(1, 0.5)',
          clearProps: 'x',
        });
      break;

    case 'glow':
      gsap
        .timeline()
        .to(avatar, {
          filter: tokens.avatarGlowFilter,
          scale: 1.02,
          duration: toSeconds(DURATION.SLOW),
          ease: 'power2.out',
        })
        .to(avatar, {
          filter: tokens.avatarGlowFilter,
          scale: 1.02,
          duration: toSeconds(reactionDuration * 0.5),
        })
        .to(avatar, {
          filter: tokens.avatarResetFilter,
          scale: 1,
          duration: toSeconds(DURATION.SLOW),
          ease: 'power2.in',
          clearProps: 'filter,scale',
        });
      break;

    case 'pulse':
      gsap
        .timeline()
        .to(avatar, { scale: 1.05, duration: toSeconds(DURATION.NORMAL), ease: 'power2.out' })
        .to(avatar, { scale: 1, duration: toSeconds(DURATION.FAST), ease: 'power2.in' })
        .to(avatar, { scale: 1.03, duration: toSeconds(DURATION.FAST), ease: 'power2.out' })
        .to(avatar, {
          scale: 1,
          duration: toSeconds(DURATION.SLOW),
          ease: 'elastic.out(1, 0.8)',
          clearProps: 'scale',
        });
      break;

    default:
      gsap
        .timeline()
        .to(avatar, { y: -6, duration: toSeconds(DURATION.FAST), ease: 'power2.out' })
        .to(avatar, {
          y: 0,
          duration: toSeconds(DURATION.NORMAL),
          ease: 'elastic.out(1, 0.5)',
          clearProps: 'y',
        });
  }

  log.debug('Avatar reaction:', reaction);
}

export function getFerniMomentsStyles(tokens: MomentVisualTokens): string {
  return `
    #ferni-moments {
      pointer-events: none;
    }
    
    .ferni-moment {
      user-select: none;
      will-change: transform, opacity;
    }
    
    /* Icon moments - Lucide SVG styling */
    .ferni-moment--icon {
      filter: ${tokens.iconDropShadow};
      transition: ${tokens.iconFilterTransition};
    }
    
    .ferni-moment--icon svg {
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    
    /* Aura effect - uses persona colors from design system */
    .ferni-moment--aura {
      background: radial-gradient(
        circle,
        ${tokens.auraGlow} 0%,
        ${tokens.auraTint} 50%,
        transparent 70%
      );
    }
    
    /* Reduce motion support */
    @media (prefers-reduced-motion: reduce) {
      #ferni-moments {
        display: ${tokens.reducedDisplay};
      }
    }
  `;
}
