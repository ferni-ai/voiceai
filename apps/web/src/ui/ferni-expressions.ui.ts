/**
 * Ferni Expressions UI - Character-Level Animation System
 *
 * Thin facade owning the verbatim lid overlay SVG & stylesheet (asserted by
 * source-level dome/lid-colour tests) and delegating animation engine,
 * reactions, text-to-icon morphs, and convenience helpers to
 * ./ferni-expressions/.
 *
 * @module ferni-expressions.ui
 */

import { DURATION } from '../config/animation-constants.js';
import { createLogger } from '../utils/logger.js';
import { NEUTRAL_DOME_PATHS } from './face/dome-poses.js';
import { createConvenienceExpressions } from './ferni-expressions/convenience.js';
import {
  applyExpression,
  disposeExpressionEngine,
  getExpressionState,
  getLidBasePathsState,
  getSparkleContainerElement,
  initExpressionEngine,
  type ExpressionEngineHooks,
} from './ferni-expressions/engine.js';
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
  EMOTIONAL_EXPRESSIONS,
  type CharacterReaction,
  type EmotionalExpression,
} from './ferni-expressions/types.js';

export { EMOTIONAL_EXPRESSIONS, type CharacterReaction, type EmotionalExpression };

const log = createLogger('FerniExpressions');
const SPARKLE_WARNING_COLOR = 'var(--color-semantic-warning, #b8956a)';

function createLidOverlay(): HTMLElement | null {
  const coachAvatar = document.getElementById('coachAvatar');
  if (!coachAvatar) return null;

  const lidOverlay = document.createElement('div');
  lidOverlay.id = 'avatarLidOverlay';
  lidOverlay.className = 'avatar-lid-overlay';
  lidOverlay.innerHTML = `
    <svg viewBox="0 0 100 100" class="lid-svg" preserveAspectRatio="none">
      <!-- Top lid -->
      <path class="lid-top" d="${NEUTRAL_DOME_PATHS.top}" fill="#faf8f5"/>
      <!-- Bottom lid (for squinting) -->
      <path class="lid-bottom" d="${NEUTRAL_DOME_PATHS.bottom}" fill="#faf8f5"/>
      <!-- Dimples - subtle shadows that appear during warm expressions -->
      <!-- Positioned below eyes (cy=47) in cheek area, styled as soft shadows -->
      <ellipse class="dimple dimple-left" cx="28" cy="68" rx="4" ry="3" opacity="0"/>
      <ellipse class="dimple dimple-right" cx="72" cy="68" rx="4" ry="3" opacity="0"/>
    </svg>
    <!-- Warmth sparkle overlay -->
    <div class="warmth-sparkles"></div>
  `;

  coachAvatar.appendChild(lidOverlay);
  log.debug('Lid overlay created');
  return lidOverlay;
}

function injectStyles(): HTMLStyleElement {
  const styleElement = document.createElement('style');
  styleElement.id = 'ferni-expressions-styles';
  styleElement.textContent = `
    /* The lid overlay box, and caps live in inline-styles.css only; a copy here won the cascade. */
    .lid-svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    
    /* Lid colour lives in inline-styles.css only: the page colour, the light "cap" that carries
       the expression (Seth, 2026-10-11). A fill here outranked it in light mode. */
    
    /* Dimples - subtle shadow indents for warm expressions */
    .dimple {
      /* Semi-transparent dark creates shadow/indent effect */
      /* Works across all themes since it darkens the avatar color */
      fill: rgba(0, 0, 0, 0.12);
      transition: opacity 0.3s ease;
      filter: blur(0.5px);
    }
    
    /* Slightly softer dimples in light themes */
    [data-theme="light"] .dimple,
    [data-theme="zen"] .dimple {
      fill: rgba(0, 0, 0, 0.08);
    }
    
    /* Warmth sparkles */
    .warmth-sparkles {
      position: absolute;
      inset: 0;
      pointer-events: none;
    }
    
    /* Emotion sparkles container */
    .emotion-sparkles-container {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: var(--z-dropdown);
    }
    
    .emotion-sparkle {
      box-shadow: 
        0 0 4px var(--color-semantic-warning, #b8956a),
        0 0 8px var(--color-semantic-warning, #b8956a);
    }
    
    /* Morph icon container */
    .morph-icon-container {
      z-index: var(--z-docked);
    }
    
    .morph-icon-container svg {
      filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.15));
    }
    
    /* Reduced motion */
    @media (prefers-reduced-motion: reduce) {
      .lid-top, .lid-bottom {
        transition: none;
      }
      
      .emotion-sparkle {
        display: none;
      }
    }
  `;

  document.head.appendChild(styleElement);
  return styleElement;
}

const engineHooks: ExpressionEngineHooks = {
  injectStyles,
  createLidOverlay,
  onSparkle: () => triggerWarmthSparkle(),
  onDisposeExtra: () => {
    disposeReactions();
    disposeMorphIcon();
  },
  log,
};

export function initFerniExpressions(): void {
  initExpressionEngine(engineHooks);
}

export function setExpression(
  expression: EmotionalExpression,
  duration: number = DURATION.SLOW,
  hold: number = 0
): void {
  applyExpression(engineHooks, expression, duration, hold);
}

export function getExpression(): EmotionalExpression {
  return getExpressionState();
}

export function getLidBasePaths(): { top: string; bottom: string } | null {
  return getLidBasePathsState();
}

export function dispose(): void {
  disposeExpressionEngine(engineHooks);
}

const reactionDeps: ReactionDeps = {
  setExpression,
  getSparkleContainer: getSparkleContainerElement,
  sparkleWarningColor: SPARKLE_WARNING_COLOR,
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
