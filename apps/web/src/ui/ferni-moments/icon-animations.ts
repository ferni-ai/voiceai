/**
 * Icon-based Pixar morph and scatter GSAP animations for Ferni Moments UI.
 *
 * @module ferni-moments/icon-animations
 */

import { DURATION } from '../../config/animation-constants.js';
import { gsap } from '../../utils/gsap-setup.js';
import { createLogger } from '../../utils/logger.js';
import { morphIconToText, morphTextToIcon, setExpression } from '../ferni-expressions.ui.js';
import { ICONS } from './icons.js';
import {
  toSeconds,
  type MomentConfig,
  type MomentIconKey,
  type MomentVisualTokens,
} from './types.js';

const log = createLogger('FerniMoments');

function getExpressionForConfig(config: MomentConfig): Parameters<typeof setExpression>[0] | null {
  switch (config.avatarReaction) {
    case 'bounce':
      return 'happy';
    case 'glow':
      return 'delighted';
    case 'tilt':
      return 'curious';
    case 'nod':
      return 'empathetic';
    case 'shake':
      return 'worried';
    case 'pulse':
      return 'excited';
    default:
      return null;
  }
}

function playIconAnimation(
  element: HTMLElement,
  animation: MomentConfig['animation'],
  duration: number
): void {
  switch (animation) {
    case 'bounce':
      gsap
        .timeline({ repeat: 2, yoyo: true })
        .to(element, { y: -8, duration: toSeconds(duration / 6), ease: 'power2.out' })
        .to(element, { y: 0, duration: toSeconds(duration / 6), ease: 'bounce.out' });
      break;

    case 'pulse':
      gsap
        .timeline({ repeat: 3 })
        .to(element, { scale: 1.15, duration: toSeconds(duration / 8), ease: 'power2.out' })
        .to(element, { scale: 1, duration: toSeconds(duration / 8), ease: 'power2.in' });
      break;

    case 'float':
      gsap.to(element, {
        y: -6,
        duration: toSeconds(duration / 2),
        ease: 'sine.inOut',
        yoyo: true,
        repeat: 1,
      });
      break;

    case 'spin':
      gsap.to(element, {
        rotation: 360,
        duration: toSeconds(duration),
        ease: 'power1.inOut',
      });
      break;

    case 'shake':
      gsap
        .timeline({ repeat: 4 })
        .to(element, { x: -3, rotation: -5, duration: 0.05, ease: 'power1.inOut' })
        .to(element, { x: 3, rotation: 5, duration: 0.05, ease: 'power1.inOut' })
        .to(element, { x: 0, rotation: 0, duration: 0.05, ease: 'power1.out' });
      break;

    case 'grow':
      gsap.from(element, {
        scale: 0.5,
        duration: toSeconds(duration * 0.6),
        ease: 'elastic.out(1, 0.4)',
      });
      break;

    case 'fade':
    default:
      break;
  }
}

async function playDramaticIconMoment(
  iconSvg: string,
  config: MomentConfig,
  tokens: MomentVisualTokens
): Promise<void> {
  const expressionForMoment = getExpressionForConfig(config);
  if (expressionForMoment) {
    setExpression(expressionForMoment, DURATION.FAST);
  }

  const iconElement = await morphTextToIcon(iconSvg, DURATION.MODERATE);
  if (!iconElement) {
    log.warn('Failed to create icon element');
    return;
  }

  iconElement.style.color = config.color ?? tokens.personaPrimary;
  playIconAnimation(iconElement, config.animation, config.duration);

  const holdDuration = Math.max(config.duration - DURATION.MODERATE - DURATION.MODERATE, 300);
  await new Promise<void>((resolve) => setTimeout(resolve, holdDuration));
  await morphIconToText(iconElement);

  if (expressionForMoment) {
    setExpression('neutral', DURATION.SLOW);
  }

  log.debug('Dramatic icon moment complete');
}

function appendScatterIcons(
  momentContainer: HTMLElement,
  iconKey: MomentIconKey,
  config: MomentConfig,
  tokens: MomentVisualTokens,
  count: number,
  masterTL: ReturnType<typeof gsap.timeline>
): void {
  for (let i = 0; i < count; i++) {
    const iconWrapper = document.createElement('div');
    iconWrapper.className = `ferni-moment ferni-moment--icon ferni-moment--scatter`;
    iconWrapper.innerHTML = ICONS[iconKey];

    const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
    const distance = 35 + Math.random() * 25;
    const targetX = Math.cos(angle) * distance;
    const targetY = Math.sin(angle) * distance;
    const size = 14 + Math.random() * 10;
    const staggerDelay = i * 0.08;

    iconWrapper.style.cssText = `
      position: absolute;
      width: ${size}px;
      height: ${size}px;
      color: ${config.color ?? tokens.personaPrimary};
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      opacity: 0;
      transform: scale(0);
    `;

    const svg = iconWrapper.querySelector('svg');
    if (svg) {
      svg.style.width = '100%';
      svg.style.height = '100%';
    }

    momentContainer.appendChild(iconWrapper);

    masterTL.to(
      iconWrapper,
      {
        x: targetX,
        y: targetY,
        opacity: 1,
        scale: 1,
        rotation: (Math.random() - 0.5) * 30,
        duration: toSeconds(DURATION.SLOW),
        ease: 'back.out(2)',
      },
      toSeconds(DURATION.FAST) + staggerDelay
    );
  }
}

function playScatterIconMoment(
  momentContainer: HTMLElement,
  iconKey: MomentIconKey,
  config: MomentConfig,
  tokens: MomentVisualTokens
): void {
  const count = config.count ?? 3;
  const avatarText = document.getElementById('avatarText');
  const coachAvatar = document.getElementById('coachAvatar');

  const masterTL = gsap.timeline({
    onComplete: () => log.debug('Scatter moment complete'),
  });

  if (coachAvatar) {
    masterTL.to(
      coachAvatar,
      { scaleY: 0.96, scaleX: 1.02, duration: toSeconds(DURATION.FAST), ease: 'power2.in' },
      0
    );
  }

  if (avatarText) {
    masterTL.to(
      avatarText,
      { opacity: 0.3, scale: 0.9, duration: toSeconds(DURATION.FAST), ease: 'power2.in' },
      0
    );
  }

  appendScatterIcons(momentContainer, iconKey, config, tokens, count, masterTL);

  if (coachAvatar) {
    masterTL.to(
      coachAvatar,
      { scaleY: 1, scaleX: 1, duration: toSeconds(DURATION.NORMAL), ease: 'elastic.out(1, 0.7)' },
      toSeconds(DURATION.FAST)
    );
  }

  const holdDuration = config.duration - DURATION.FAST - DURATION.SLOW - DURATION.NORMAL;
  const exitStart = toSeconds(DURATION.FAST + DURATION.SLOW + Math.max(holdDuration, 400));

  masterTL.to(
    '.ferni-moment--scatter',
    {
      y: '-=20',
      opacity: 0,
      scale: 0.6,
      duration: toSeconds(DURATION.NORMAL),
      ease: 'power2.in',
      stagger: 0.03,
    },
    exitStart
  );

  if (avatarText) {
    masterTL.to(
      avatarText,
      {
        opacity: 1,
        scale: 1,
        duration: toSeconds(DURATION.SLOW),
        ease: 'elastic.out(1, 0.7)',
        clearProps: 'opacity,scale,transform',
      },
      exitStart + toSeconds(DURATION.FAST)
    );
  }

  masterTL.call(
    () => {
      momentContainer.querySelectorAll('.ferni-moment--scatter').forEach((el) => el.remove());
    },
    [],
    exitStart + toSeconds(DURATION.SLOW)
  );
}

export function playIconMoment(
  momentContainer: HTMLElement,
  config: MomentConfig,
  tokens: MomentVisualTokens
): void {
  const count = config.count ?? 1;
  const iconKey = config.icon;

  if (!iconKey || !ICONS[iconKey]) {
    log.warn('Missing icon for moment:', iconKey);
    return;
  }

  if (count === 1) {
    void playDramaticIconMoment(ICONS[iconKey], config, tokens);
    return;
  }

  playScatterIconMoment(momentContainer, iconKey, config, tokens);
}
