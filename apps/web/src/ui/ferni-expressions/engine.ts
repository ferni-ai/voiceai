/**
 * Core expression state and GSAP lid-animation engine for Ferni Expressions UI.
 *
 * @module ui/ferni-expressions/engine
 */

import { DURATION } from '../../config/animation-constants.js';
import { gsap } from '../../utils/gsap-setup.js';
import {
  expressionMotion,
  holdReturnTarget,
  noteExpressionSet,
} from '../avatar-motion/expression-easing.js';
import { resetFeelingPosture, tweenFeelingPosture } from '../avatar-motion/feeling-posture.js';
import { resetLidPathOwner, tweenLidPaths } from '../avatar-motion/lid-path-owner.js';
import { moodActing } from '../avatar-motion/mood-acting-hook.js';
import { domePaths, type DomePose } from '../face/dome-poses.js';
import { handOffToFaceEngine } from '../face/face-engine.js';
import { activeDomePoses } from '../face/readable-domes.js';
import type { EmotionalExpression } from './types.js';

const toSeconds = (ms: number): number => ms / 1000;
const expressionDomes = (): Readonly<Record<EmotionalExpression, DomePose>> => activeDomePoses();

export interface ExpressionEngineHooks {
  injectStyles: () => HTMLStyleElement | null;
  createLidOverlay: () => HTMLElement | null;
  onSparkle: () => void;
  onDisposeExtra: () => void;
  log: { info: (...args: unknown[]) => void; debug: (...args: unknown[]) => void };
}

let isInitialized = false;
let currentExpression: EmotionalExpression = 'neutral';
let currentLidBase: { top: string; bottom: string } | null = null;
let lidOverlay: HTMLElement | null = null;
let sparkleContainer: HTMLElement | null = null;
let styleElement: HTMLStyleElement | null = null;
let expressionTimeline: gsap.core.Timeline | null = null;

function cleanupOrphanedElements(): void {
  document.querySelectorAll('#avatarLidOverlay').forEach((el) => el.remove());
  document.querySelectorAll('.avatar-lid-overlay').forEach((el) => el.remove());
  document.querySelectorAll('#emotionSparkles').forEach((el) => el.remove());
  document.querySelectorAll('.emotion-sparkles-container').forEach((el) => el.remove());
  document.querySelectorAll('.morph-icon-container').forEach((el) => el.remove());
}

function createSparkleContainer(): void {
  const coach = document.getElementById('coach');
  if (!coach) return;

  sparkleContainer = document.createElement('div');
  sparkleContainer.id = 'emotionSparkles';
  sparkleContainer.className = 'emotion-sparkles-container';
  coach.appendChild(sparkleContainer);
}

export function initExpressionEngine(hooks: ExpressionEngineHooks): void {
  if (isInitialized) return;

  cleanupOrphanedElements();
  if (!styleElement) styleElement = hooks.injectStyles();
  lidOverlay = hooks.createLidOverlay();
  createSparkleContainer();

  isInitialized = true;
  hooks.log.info('Ferni expressions system initialized');
}

export function applyExpression(
  hooks: ExpressionEngineHooks,
  expression: EmotionalExpression,
  duration: number = DURATION.SLOW,
  hold: number = 0
): void {
  if (handOffToFaceEngine(expression, 'reaction', hold)) return;
  if (!isInitialized) initExpressionEngine(hooks);
  if (!lidOverlay || expression === currentExpression) return;
  if (expressionTimeline) expressionTimeline.kill();

  const prevExpression = currentExpression;
  currentExpression = expression;

  const lidTop = lidOverlay.querySelector('.lid-top') as SVGPathElement;
  const lidBottom = lidOverlay.querySelector('.lid-bottom') as SVGPathElement;
  const dimpleLeft = lidOverlay.querySelector('.dimple-left') as SVGEllipseElement;
  const dimpleRight = lidOverlay.querySelector('.dimple-right') as SVGEllipseElement;
  const sparkles = lidOverlay.querySelector('.warmth-sparkles') as HTMLElement;

  if (!lidTop || !lidBottom) return;

  const config = expressionDomes()[expression];
  if (!config) return;
  const paths = domePaths(config);
  currentLidBase = paths;

  const tl = gsap.timeline();
  expressionTimeline = tl;
  const motion = expressionMotion(expression, duration);
  const at = {
    durationS: toSeconds(motion.durationMs),
    ease: motion.ease,
    atS: toSeconds(motion.delayMs),
  };

  if (motion.anticipate && (prevExpression !== 'neutral' || expression !== 'neutral')) {
    tl.to(
      [lidTop, lidBottom],
      { scaleY: 0.95, duration: toSeconds(DURATION.MICRO), ease: 'power2.in' },
      0
    );
  }
  tl.to([lidTop, lidBottom], { scaleY: 1, duration: at.durationS, ease: motion.ease }, at.atS);
  tweenLidPaths(tl, lidTop, lidBottom, paths, at);
  tweenFeelingPosture(tl, lidOverlay.closest('.avatar-container'), motion.liftPx, at);
  moodActing.act(expression);

  if (dimpleLeft && dimpleRight) {
    const dimpleOpacity = config.dimpleOpacity ?? 0;
    tl.to(
      [dimpleLeft, dimpleRight],
      {
        opacity: dimpleOpacity,
        duration: toSeconds(motion.durationMs * 0.8),
        ease: dimpleOpacity > 0 ? 'power2.out' : 'power2.in',
      },
      toSeconds(motion.delayMs)
    );
  }

  if (config.sparkle && sparkles) hooks.onSparkle();

  noteExpressionSet(expression, hold);
  if (hold > 0) {
    const rest = (): void => applyExpression(hooks, holdReturnTarget('neutral', expressionDomes()));
    tl.call(rest, [], `+=${toSeconds(hold)}`);
  }

  hooks.log.debug('Expression set:', expression);
}

export function getExpressionState(): EmotionalExpression {
  return currentExpression;
}

export function getLidBasePathsState(): { top: string; bottom: string } | null {
  return currentLidBase;
}

export function getSparkleContainerElement(): HTMLElement | null {
  return sparkleContainer;
}

export function disposeExpressionEngine(hooks: ExpressionEngineHooks): void {
  if (expressionTimeline) expressionTimeline.kill();
  hooks.onDisposeExtra();

  lidOverlay?.remove();
  sparkleContainer?.remove();
  styleElement?.remove();

  lidOverlay = null;
  sparkleContainer = null;
  styleElement = null;
  currentExpression = 'neutral';
  currentLidBase = null;
  resetLidPathOwner();
  resetFeelingPosture();
  isInitialized = false;
  hooks.log.debug('Ferni expressions disposed');
}
