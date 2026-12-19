/**
 * Avatar Sidekicks - Expressive Side Companions
 *
 * Thin facade orchestrating one-at-a-time sidekick lifecycle, arrival quiet
 * window, and public preset API while delegating icons, animation, event
 * wiring, presets, and verbatim styles to ./avatar-sidekicks/.
 *
 * @module avatar-sidekicks.ui
 */

import { gsap } from '../utils/gsap-setup.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import {
  isSidekickActingOn,
  resetActedPropHistory,
  takeActedPropTurn,
} from './sidekick-acting/index.js';
import {
  cleanupSidekickElements,
  createSidekickContainer,
  fadeOutSidekick,
  mountActedSidekickProp,
  mountStandardSidekick,
  SIDEKICK_YIELD_MS,
} from './avatar-sidekicks/animator.js';
import { setupSidekickEventListeners } from './avatar-sidekicks/events.js';
import {
  SIDEKICK_CATEGORIES,
  SIDEKICK_ICONS,
  type ActiveSidekick,
  type PendingShow,
  type SidekickConfig,
  type SidekickCssTokens,
  type SidekickIcon,
  type SidekickPosition,
} from './avatar-sidekicks/icons.js';
import { createSidekickPresets } from './avatar-sidekicks/presets.js';
import { injectSidekickStyles, removeSidekickStyles } from './avatar-sidekicks/styles.js';

export { SIDEKICK_YIELD_MS };
export type { SidekickIcon, SidekickPosition };

const log = createLogger('AvatarSidekicks');

/** No sidekick in the first seconds of a call: the arrival is his face, not props. */
export const SIDEKICK_QUIET_AFTER_CONNECT_MS = 3000;

const SIDEKICK_CSS_TOKENS: SidekickCssTokens = {
  personaPrimaryDefault: 'var(--persona-primary, #4a6741)',
  warningTerracotta: 'var(--color-semantic-warning, #c4856a)',
  textSecondaryWarm: 'var(--color-text-secondary, #9a7b5a)',
  textMutedSlate: 'var(--color-text-muted, #5a6b8a)',
  warningGold: 'var(--color-semantic-warning, #b8956a)',
  errorRose: 'var(--color-semantic-error, #a67a6a)',
  successSage: 'var(--color-semantic-success, #4a6741)',
  important: '!important',
  iconShadow: 'drop-shadow(0 2px 4px rgba(44, 37, 32, 0.2))',
  glowBg: 'var(--persona-glow, rgba(74, 103, 65, 0.2))',
  darkIconShadow: 'drop-shadow(0 2px 6px rgba(0, 0, 0, 0.4))',
};

let container: HTMLElement | null = null;
let leftSlot: HTMLElement | null = null;
let rightSlot: HTMLElement | null = null;
let current: ActiveSidekick | null = null;
let yielding: ActiveSidekick | null = null;
let queued: PendingShow | null = null;
let quietUntil = 0;
let isInitialized = false;
let eventAbortController: AbortController | null = null;

const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

export function initAvatarSidekicks(): void {
  if (isInitialized) return;

  cleanupSidekickElements();
  injectSidekickStyles(SIDEKICK_CSS_TOKENS);
  const created = createSidekickContainer();
  container = created.container;
  leftSlot = created.leftSlot;
  rightSlot = created.rightSlot;

  if (!eventAbortController) {
    eventAbortController = setupSidekickEventListeners({
      onConversationStart: quietForArrival,
      showSidekick,
      showSidekickPair,
    });
  }

  isInitialized = true;
  log.info('Avatar sidekicks initialized');
}

export function showSidekick(config: SidekickConfig): void {
  if (!isInitialized) initAvatarSidekicks();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced && !isSidekickActingOn()) return; // acted props fade in place instead
  if (Date.now() < quietUntil) return;
  if (!takeActedPropTurn(config.icon)) return;

  const {
    icon,
    position = 'right',
    duration = 2500,
    color = SIDEKICK_CSS_TOKENS.personaPrimaryDefault,
    size = 'md',
    animation = 'float',
  } = config;

  const show: PendingShow = {
    icon,
    slot: position === 'left' ? 'left' : 'right',
    duration,
    color,
    size,
    animation,
  };

  if (yielding !== null || current !== null) {
    queued = show;
    yieldCurrent();
  } else {
    mountSidekick(show);
  }

  log.debug('Sidekick shown:', icon, show.slot);
}

export function showSidekickPair(
  leftIcon: SidekickIcon,
  _rightIcon: SidekickIcon,
  duration = 2500
): void {
  showSidekick({ icon: leftIcon, position: 'left', duration });
}

export function clearAllSidekicks(): void {
  for (const sidekick of [current, yielding]) {
    if (!sidekick) continue;
    sidekick.timeline.kill();
    gsap.killTweensOf(sidekick.element);
    sidekick.element.remove();
  }
  current = null;
  yielding = null;
  queued = null;
}

function yieldCurrent(): void {
  const leaving = current;
  if (!leaving) return;
  current = null;
  yielding = leaving;

  fadeOutSidekick(leaving);

  trackedTimeout(() => {
    leaving.element.remove();
    if (yielding === leaving) yielding = null;
    const next = queued;
    queued = null;
    if (next && Date.now() >= quietUntil) mountSidekick(next);
  }, SIDEKICK_YIELD_MS);
}

function quietForArrival(): void {
  quietUntil = Date.now() + SIDEKICK_QUIET_AFTER_CONNECT_MS;
  queued = null;
  yieldCurrent();
}

function mountSidekick(show: PendingShow): void {
  const clearIfCurrent = (element: HTMLElement): void => {
    if (current?.element === element) current = null;
  };
  if (isSidekickActingOn() && container) {
    current = mountActedSidekickProp(show, container, clearIfCurrent);
    return;
  }
  current = mountStandardSidekick(show, { leftSlot, rightSlot }, clearIfCurrent);
}

export function dispose(): void {
  _clearAllTimeouts();
  resetActedPropHistory();
  clearAllSidekicks();

  if (eventAbortController) {
    eventAbortController.abort();
    eventAbortController = null;
  }

  quietUntil = 0;
  container?.remove();
  container = null;
  leftSlot = null;
  rightSlot = null;
  isInitialized = false;

  removeSidekickStyles();
  log.debug('Avatar sidekicks disposed');
}

const presets = createSidekickPresets(showSidekick, showSidekickPair, SIDEKICK_CSS_TOKENS);

export const {
  showTimeOfDaySidekick,
  showIdea,
  showLove,
  showCelebration,
  showMusic,
  showThinking,
  showWave,
  showReading,
  showListening,
  showWellness,
  showCreative,
  showHope,
  showGrounding,
  showCalm,
  showEnergy,
  showProgress,
  showLaunch,
  showGrowth,
  showAchievement,
  showGift,
  showBirthday,
  showRecognition,
  showFocus,
  showPlanning,
  showComplete,
} = presets;

export const avatarSidekicks = {
  init: initAvatarSidekicks,
  show: showSidekick,
  showPair: showSidekickPair,
  clear: clearAllSidekicks,
  dispose,
  timeOfDay: showTimeOfDaySidekick,
  idea: showIdea,
  thinking: showThinking,
  focus: showFocus,
  love: showLove,
  celebrate: showCelebration,
  wave: showWave,
  hope: showHope,
  music: showMusic,
  listening: showListening,
  reading: showReading,
  wellness: showWellness,
  creative: showCreative,
  energy: showEnergy,
  progress: showProgress,
  launch: showLaunch,
  growth: showGrowth,
  grounding: showGrounding,
  calm: showCalm,
  achievement: showAchievement,
  gift: showGift,
  birthday: showBirthday,
  recognition: showRecognition,
  planning: showPlanning,
  complete: showComplete,
  icons: Object.keys(SIDEKICK_ICONS) as SidekickIcon[],
  categories: SIDEKICK_CATEGORIES,
};

export default avatarSidekicks;
