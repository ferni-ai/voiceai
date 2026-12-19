/**
 * Ferni Expressions UI - Character-Level Animation System
 *
 * Thin facade orchestrating avatar lid expressions, reactions, text-to-icon
 * morphs, convenience helpers, and verbatim styles in ./ferni-expressions/.
 *
 * @module ferni-expressions.ui
 */

import { DURATION } from '../config/animation-constants.js';
import { gsap } from '../utils/gsap-setup.js';
import { createLogger } from '../utils/logger.js';
import {
  expressionMotion,
  holdReturnTarget,
  noteExpressionSet,
} from './avatar-motion/expression-easing.js';
import { resetFeelingPosture, tweenFeelingPosture } from './avatar-motion/feeling-posture.js';
import { resetLidPathOwner, tweenLidPaths } from './avatar-motion/lid-path-owner.js';
import { domePaths, type DomePose } from './face/dome-poses.js';
import { handOffToFaceEngine } from './face/face-engine.js';
import { activeDomePoses } from './face/readable-domes.js';
import { createConvenienceExpressions } from './ferni-expressions/convenience.js';
import { disposeMorphIcon, morphIconToText, morphTextToIcon } from './ferni-expressions/morph.js';
import {
  disposeReactions,
  runContemplation,
  runHeldPose,
  runNoticing,
  runRealization,
  runWarmthSparkle,
  type ReactionDeps,
} from './ferni-expressions/reactions.js';
import {
  buildFerniExpressionsCss,
  buildLidOverlayHtml,
  cleanupOrphanedElements,
} from './ferni-expressions/styles.js';
import {
  EMOTIONAL_EXPRESSIONS,
  type CharacterReaction,
  type EmotionalExpression,
  type FerniExpressionsCssTokens,
} from './ferni-expressions/types.js';

export { EMOTIONAL_EXPRESSIONS, type CharacterReaction, type EmotionalExpression };

const log = createLogger('FerniExpressions');
const toSeconds = (ms: number): number => ms / 1000;

const FERNI_EXPRESSIONS_CSS_TOKENS: FerniExpressionsCssTokens = {
  lidFill: '#faf8f5',
  sparkleWarningColor: 'var(--color-semantic-warning, #b8956a)',
  dimpleFill: 'rgba(0, 0, 0, 0.12)',
  dimpleTransition: 'opacity 0.3s ease',
  dimpleLightFill: 'rgba(0, 0, 0, 0.08)',
  sparkleBoxShadow:
    'box-shadow: \n        0 0 4px var(--color-semantic-warning, #b8956a),\n        0 0 8px var(--color-semantic-warning, #b8956a)',
  morphSvgFilter: 'drop-shadow(0 2px 4px rgba(0, 0, 0, 0.15))',
};

const expressionDomes = (): Readonly<Record<EmotionalExpression, DomePose>> => activeDomePoses();
let isInitialized = false;
let currentExpression: EmotionalExpression = 'neutral';
let currentLidBase: { top: string; bottom: string } | null = null;
let lidOverlay: HTMLElement | null = null;
let sparkleContainer: HTMLElement | null = null;
let styleElement: HTMLStyleElement | null = null;
let expressionTimeline: gsap.core.Timeline | null = null;

export function initFerniExpressions(): void {
  if (isInitialized) return;
  cleanupOrphanedElements();
  injectStyles();
  createLidOverlay();
  createSparkleContainer();
  isInitialized = true;
  log.info('Ferni expressions system initialized');
}

function createLidOverlay(): void {
  const coachAvatar = document.getElementById('coachAvatar');
  if (!coachAvatar) return;

  lidOverlay = document.createElement('div');
  lidOverlay.id = 'avatarLidOverlay';
  lidOverlay.className = 'avatar-lid-overlay';
  lidOverlay.innerHTML = buildLidOverlayHtml(FERNI_EXPRESSIONS_CSS_TOKENS);

  coachAvatar.appendChild(lidOverlay);
  log.debug('Lid overlay created');
}

function createSparkleContainer(): void {
  const coach = document.getElementById('coach');
  if (!coach) return;

  sparkleContainer = document.createElement('div');
  sparkleContainer.id = 'emotionSparkles';
  sparkleContainer.className = 'emotion-sparkles-container';
  coach.appendChild(sparkleContainer);
}

function injectStyles(): void {
  if (styleElement) return;
  styleElement = document.createElement('style');
  styleElement.id = 'ferni-expressions-styles';
  styleElement.textContent = buildFerniExpressionsCss(FERNI_EXPRESSIONS_CSS_TOKENS);
  document.head.appendChild(styleElement);
}

export function setExpression(
  expression: EmotionalExpression,
  duration: number = DURATION.SLOW,
  hold: number = 0
): void {
  if (handOffToFaceEngine(expression, 'reaction', hold)) return;
  if (!isInitialized) initFerniExpressions();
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

  if (config.sparkle && sparkles) triggerWarmthSparkle();

  noteExpressionSet(expression, hold);
  if (hold > 0) {
    const rest = (): void => setExpression(holdReturnTarget('neutral', expressionDomes()));
    tl.call(rest, [], `+=${toSeconds(hold)}`);
  }
  log.debug('Expression set:', expression);
}

export function getExpression(): EmotionalExpression {
  return currentExpression;
}

export function getLidBasePaths(): { top: string; bottom: string } | null {
  return currentLidBase;
}

const reactionDeps: ReactionDeps = {
  setExpression,
  getSparkleContainer: () => sparkleContainer,
  tokens: FERNI_EXPRESSIONS_CSS_TOKENS,
  log,
};

export const playRealization = (): void => runRealization(reactionDeps);
export const playHeldPose = (
  peakExpression: EmotionalExpression = 'happy',
  holdDuration: number = DURATION.SLOW
): void => runHeldPose(reactionDeps, peakExpression, holdDuration);
export const playContemplation = (duration: number = 2000): void =>
  runContemplation(reactionDeps, duration);
export const playNoticing = (duration: number = 1200): void => runNoticing(reactionDeps, duration);
export const triggerWarmthSparkle = (): void => runWarmthSparkle(reactionDeps);

export { morphIconToText, morphTextToIcon };

const convenience = createConvenienceExpressions({
  setExpression,
  playHeldPose,
  playContemplation,
  playNoticing,
});

export const {
  expressHappy,
  expressDelight,
  expressSurprise,
  expressCuriosity,
  expressSkepticism,
  expressWorry,
  expressSadness,
  expressSleepy,
  expressEmpathy,
  expressExcitement,
  expressContemplation,
  expressNoticing,
  expressHoldingSpace,
  expressFrustrated,
  expressAnxious,
  expressListening,
  expressSpeaking,
} = convenience;

export function dispose(): void {
  if (expressionTimeline) expressionTimeline.kill();
  disposeReactions();
  lidOverlay?.remove();
  sparkleContainer?.remove();
  styleElement?.remove();
  disposeMorphIcon();

  lidOverlay = null;
  sparkleContainer = null;
  styleElement = null;
  currentExpression = 'neutral';
  currentLidBase = null;
  resetLidPathOwner();
  resetFeelingPosture();
  isInitialized = false;
  log.debug('Ferni expressions disposed');
}

export const ferniExpressions = {
  init: initFerniExpressions,
  dispose,
  setExpression,
  getExpression,
  realization: playRealization,
  heldPose: playHeldPose,
  contemplation: playContemplation,
  noticing: playNoticing,
  warmthSparkle: triggerWarmthSparkle,
  morphTextToIcon,
  morphIconToText,
  happy: expressHappy,
  delight: expressDelight,
  surprise: expressSurprise,
  curious: expressCuriosity,
  skeptical: expressSkepticism,
  worry: expressWorry,
  sad: expressSadness,
  sleepy: expressSleepy,
  empathy: expressEmpathy,
  excited: expressExcitement,
  contemplative: expressContemplation,
  notice: expressNoticing,
  holdSpace: expressHoldingSpace,
  frustrated: expressFrustrated,
  anxious: expressAnxious,
  listening: expressListening,
  speaking: expressSpeaking,
};

export const pixarEmotions = ferniExpressions;
export const initPixarEmotions = initFerniExpressions;
export default ferniExpressions;
