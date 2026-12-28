/**
 * Easter Eggs UI — Achievement tracking & notifications
 *
 * @module easter-eggs/achievements
 */

import { t } from '../../i18n/index.js';
import { isToastRegionEnabled } from '../overlay/toast-flag.js';
import { showToast } from '../overlay/toast-region.js';
import { soundUI } from '../sound.ui.js';
import {
  getAchievementDescCssText,
  getAchievementIconCssText,
  getAchievementNotificationCssText,
  getAchievementNotificationHtml,
  getAchievementTitleCssText,
} from './styles.js';
import type { Achievement, EasterEggsCssTokens, TrackedTimeoutFn } from './types.js';

function createInitialAchievements(): Achievement[] {
  return [
    {
      id: 'konami',
      nameKey: 'easterEggs.achievements.konami.name',
      descriptionKey: 'easterEggs.achievements.konami.description',
      unlocked: false,
    },
    {
      id: 'disco',
      nameKey: 'easterEggs.achievements.disco.name',
      descriptionKey: 'easterEggs.achievements.disco.description',
      unlocked: false,
    },
    {
      id: 'matrix',
      nameKey: 'easterEggs.achievements.matrix.name',
      descriptionKey: 'easterEggs.achievements.matrix.description',
      unlocked: false,
    },
    {
      id: 'rainbow',
      nameKey: 'easterEggs.achievements.rainbow.name',
      descriptionKey: 'easterEggs.achievements.rainbow.description',
      unlocked: false,
    },
    {
      id: 'eye-poke',
      nameKey: 'easterEggs.achievements.eyePoke.name',
      descriptionKey: 'easterEggs.achievements.eyePoke.description',
      unlocked: false,
    },
    {
      id: 'shake',
      nameKey: 'easterEggs.achievements.shake.name',
      descriptionKey: 'easterEggs.achievements.shake.description',
      unlocked: false,
    },
    {
      id: 'triple-click',
      nameKey: 'easterEggs.achievements.tripleClick.name',
      descriptionKey: 'easterEggs.achievements.tripleClick.description',
      unlocked: false,
    },
    {
      id: 'petting',
      nameKey: 'easterEggs.achievements.petting.name',
      descriptionKey: 'easterEggs.achievements.petting.description',
      unlocked: false,
    },
    {
      id: 'stretch',
      nameKey: 'easterEggs.achievements.stretch.name',
      descriptionKey: 'easterEggs.achievements.stretch.description',
      unlocked: false,
    },
    {
      id: 'tilt',
      nameKey: 'easterEggs.achievements.tilt.name',
      descriptionKey: 'easterEggs.achievements.tilt.description',
      unlocked: false,
    },
  ];
}

export class AchievementsController {
  private readonly achievements = createInitialAchievements();

  constructor(
    private readonly tokens: EasterEggsCssTokens,
    private readonly trackedTimeout: TrackedTimeoutFn
  ) {}

  load(): void {
    try {
      const saved = localStorage.getItem('ferni-achievements');
      if (saved) {
        const ids = JSON.parse(saved) as string[];
        ids.forEach((id) => {
          const achievement = this.achievements.find((a) => a.id === id);
          if (achievement) {
            achievement.unlocked = true;
          }
        });
      }
    } catch {
      // localStorage not available or corrupted
    }
  }

  unlock(id: string): void {
    const achievement = this.achievements.find((a) => a.id === id);
    if (!achievement || achievement.unlocked) return;

    achievement.unlocked = true;
    achievement.unlockedAt = Date.now();

    try {
      const saved = this.achievements.filter((a) => a.unlocked).map((a) => a.id);
      localStorage.setItem('ferni-achievements', JSON.stringify(saved));
    } catch {
      // localStorage not available
    }

    window.dispatchEvent(
      new CustomEvent('ferni:achievement-unlocked', {
        detail: { id, achievement },
      })
    );

    this.showNotification(achievement);
  }

  isUnlocked(id: string): boolean {
    return Boolean(this.achievements.find((a) => a.id === id)?.unlocked);
  }

  getAll(): Achievement[] {
    return [...this.achievements];
  }

  getUnlockedCount(): number {
    return this.achievements.filter((a) => a.unlocked).length;
  }

  private showNotification(achievement: Achievement): void {
    const notification = document.createElement('div');
    notification.className = 'achievement-notification';
    const achievementName = t(achievement.nameKey);
    const achievementDesc = t(achievement.descriptionKey);
    if (isToastRegionEnabled()) {
      // The toast region: the top lane, clear of the call controls, queued.
      showToast({ kind: 'achievement', title: achievementName, message: achievementDesc });
      soundUI.play('success');
      return;
    }
    notification.innerHTML = getAchievementNotificationHtml(
      this.tokens,
      achievementName,
      achievementDesc
    );
    notification.style.cssText = getAchievementNotificationCssText(this.tokens);

    const icon = notification.querySelector('.achievement-icon');
    if (icon instanceof HTMLElement) {
      icon.style.cssText = getAchievementIconCssText(this.tokens);
    }

    const title = notification.querySelector('.achievement-title');
    if (title instanceof HTMLElement) {
      title.style.cssText = getAchievementTitleCssText(this.tokens);
    }

    const desc = notification.querySelector('.achievement-desc');
    if (desc instanceof HTMLElement) {
      desc.style.cssText = getAchievementDescCssText(this.tokens);
    }

    document.body.appendChild(notification);

    requestAnimationFrame(() => {
      notification.style.transform = 'translateX(0)';
    });

    soundUI.play('success');

    this.trackedTimeout(() => {
      notification.style.transform = 'translateX(120%)';
      this.trackedTimeout(() => notification.remove(), 400);
    }, 4000);
  }
}
