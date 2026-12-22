/**
 * Avatar Sidekicks Convenience Presets
 *
 * @module avatar-sidekicks/presets
 */

import type { SidekickConfig, SidekickCssTokens, SidekickIcon } from './icons.js';

type ShowFn = (config: SidekickConfig) => void;
type PairFn = (leftIcon: SidekickIcon, rightIcon: SidekickIcon, duration?: number) => void;

export interface SidekickPresets {
  showTimeOfDaySidekick: () => void;
  showIdea: () => void;
  showLove: () => void;
  showCelebration: () => void;
  showMusic: () => void;
  showThinking: () => void;
  showWave: () => void;
  showReading: () => void;
  showListening: () => void;
  showWellness: () => void;
  showCreative: () => void;
  showHope: () => void;
  showGrounding: () => void;
  showCalm: () => void;
  showEnergy: () => void;
  showProgress: () => void;
  showLaunch: () => void;
  showGrowth: () => void;
  showAchievement: () => void;
  showGift: () => void;
  showBirthday: () => void;
  showRecognition: () => void;
  showFocus: () => void;
  showPlanning: () => void;
  showComplete: () => void;
}

const makeShow =
  (showSidekick: ShowFn) =>
  (
    icon: SidekickIcon,
    position: 'left' | 'right',
    duration: number,
    color: string,
    animation: SidekickConfig['animation'],
    size?: SidekickConfig['size']
  ) =>
  (): void => {
    showSidekick({ icon, position, duration, color, animation, ...(size ? { size } : {}) });
  };

function showTimeOfDay(showSidekick: ShowFn, t: SidekickCssTokens): void {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 8) {
    showSidekick({
      icon: 'sunrise',
      position: 'right',
      duration: 3000,
      color: t.warningTerracotta,
      animation: 'float',
    });
  } else if (hour >= 8 && hour < 11) {
    showSidekick({
      icon: 'coffee',
      position: 'right',
      duration: 3000,
      color: t.textSecondaryWarm,
      animation: 'float',
    });
  } else if (hour >= 11 && hour < 17) {
    showSidekick({
      icon: 'sun',
      position: 'right',
      duration: 2500,
      color: t.warningTerracotta,
      animation: 'pulse',
    });
  } else if (hour >= 17 && hour < 19) {
    showSidekick({
      icon: 'sunset',
      position: 'right',
      duration: 3000,
      color: t.warningTerracotta,
      animation: 'float',
    });
  } else if (hour >= 19 && hour < 21) {
    showSidekick({
      icon: 'flame',
      position: 'right',
      duration: 3000,
      color: t.warningTerracotta,
      animation: 'float',
    });
  } else {
    showSidekick({
      icon: 'moon',
      position: 'right',
      duration: 3000,
      color: t.textMutedSlate,
      animation: 'float',
    });
  }
}

export function createSidekickPresets(
  showSidekick: ShowFn,
  showSidekickPair: PairFn,
  t: SidekickCssTokens
): SidekickPresets {
  const s = makeShow(showSidekick);
  const p1 = 'var(--persona-primary)';
  const p2 = 'var(--persona-secondary)';

  return {
    showTimeOfDaySidekick: () => showTimeOfDay(showSidekick, t),
    showIdea: s('lightbulb', 'left', 2000, t.warningGold, 'bounce'),
    showLove: s('heart', 'right', 2500, t.errorRose, 'float'),
    showCelebration: () => showSidekickPair('sparkles', 'star', 2500),
    showMusic: s('music', 'left', 3000, p1, 'float'),
    showThinking: s('brain', 'left', 2500, p2, 'pulse'),
    showWave: s('hand', 'right', 2000, p1, 'bounce', 'lg'),
    showReading: s('bookOpen', 'left', 3000, p2, 'float'),
    showListening: s('headphones', 'right', 3000, p1, 'pulse'),
    showWellness: s('yoga', 'left', 3000, p2, 'float'),
    showCreative: s('palette', 'left', 2500, t.warningGold, 'float'),
    showHope: () => showSidekickPair('sparkle', 'rainbow', 3000),
    showGrounding: s('leaf', 'right', 3000, p1, 'float'),
    showCalm: s('waves', 'right', 3500, t.textMutedSlate, 'float'),
    showEnergy: s('zap', 'left', 2000, t.warningGold, 'bounce'),
    showProgress: s('trendingUp', 'right', 2500, t.successSage, 'bounce'),
    showLaunch: s('rocket', 'left', 2500, p1, 'bounce'),
    showGrowth: s('grow', 'right', 3000, p1, 'float'),
    showAchievement: s('trophy', 'left', 3000, t.warningGold, 'bounce'),
    showGift: s('gift', 'right', 3000, t.errorRose, 'bounce'),
    showBirthday: () => showSidekickPair('cake', 'party', 3500),
    showRecognition: s('crown', 'left', 2500, t.warningGold, 'pulse'),
    showFocus: s('focus', 'left', 2500, p1, 'pulse'),
    showPlanning: s('calendar', 'right', 2500, p2, 'float'),
    showComplete: s('checkCircle', 'right', 2000, t.successSage, 'bounce'),
  };
}
