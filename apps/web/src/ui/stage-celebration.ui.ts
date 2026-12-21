/**
 * Relationship Progress / Stage Celebration UI
 *
 * Thin facade orchestrating stage-up celebrations and progress panel redirects
 * while delegating overlays, progress DOM, icons, and verbatim styles to
 * ./stage-celebration/.
 *
 * @module stage-celebration.ui
 */

import {
  relationshipStageService,
  type StageChangeEvent,
} from '../services/relationship-stage.service.js';
import { createLogger } from '../utils/logger.js';
import {
  createCelebrationOverlayDom,
  renderCelebrationOverlay,
} from './stage-celebration/celebration-overlay.js';
import { createProgressPanelDom } from './stage-celebration/progress-panel.js';
import { getCelebrationOverlayStyles } from './stage-celebration/styles-celebration.js';
import { getCelebrationUnlocksStyles } from './stage-celebration/styles-celebration-dark.js';
import { getJourneyPanelStyles } from './stage-celebration/styles-journey.js';
import { getJourneyThemeStyles } from './stage-celebration/styles-theme.js';
import type { StageCssTokens } from './stage-celebration/types.js';

const STAGE_CSS_TOKENS: StageCssTokens = {
  c1: 'rgba(44, 37, 32, 0.75)',
  c2: 'var(--color-bg-elevated, #FFFDFB)',
  c3: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  c4: 'var(--persona-primary)',
  c5: 'var(--color-text-primary, #2C2520)',
  c6: 'var(--color-text-secondary, #5C544A)',
  c7: 'var(--color-background-secondary, #F5F1E8)',
  c8: 'var(--color-text-muted, #756A5E)',
  c9: 'var(--persona-primary, #4a6741)',
  c10: 'var(--color-border-subtle, rgba(0, 0, 0, 0.1))',
  c11: 'var(--color-border, rgba(0, 0, 0, 0.2))',
  c12: 'var(--color-background-elevated, #FFFDFB)',
  c13: 'rgba(255, 255, 255, 0.1)',
  c14: 'rgba(255, 255, 255, 0.2)',
  c15: 'var(--persona-primary, #6b8f5e)',
  c16: 'var(--color-background-secondary, #1e1a16)',
  c17: 'var(--color-background-elevated, #352e28)',
  c18: 'var(--color-text-primary, #faf6f0)',
  c19: 'var(--color-border-subtle, rgba(44, 37, 32, 0.05))',
  c20: 'var(--color-background-tertiary, #E8E0D5)',
  c21: 'var(--persona-secondary, #3d5a35)',
  c22: 'var(--color-semantic-warning, #c49a6c)',
  c23: 'var(--color-semantic-info, #3a6b9c)',
  c24: 'var(--color-semantic-success, #3d7a52)',
  c25: 'var(--color-text-secondary, #f0ebe4)',
  c26: 'var(--color-background-tertiary, #504540)',
  c27: 'var(--color-background-tertiary, #2a241f)',
  c28: 'var(--color-text-muted, #e8e2da)',
  c29: 'var(--persona-primary, #6b8f5a)',
  s1: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  s2: '0 8px 30px var(--persona-glow)',
  s3: '0 0 0 4px var(--persona-tint, rgba(74, 103, 65, 0.2))',
  s4: '0 0 0 8px var(--persona-tint, rgba(74, 103, 65, 0.1))',
  s5: '0 4px 16px var(--persona-glow)',
  d1: '200ms',
  d2: '1.5s',
  d3: '100ms',
  d4: '300ms',
  i1: '!important',
};

let isInitialized = false;
let celebrationOverlay: HTMLElement | null = null;
let progressPanel: HTMLElement | null = null;
let styleElement: HTMLStyleElement | null = null;
const cleanupFns: (() => void)[] = [];

function injectStyles(): void {
  if (styleElement) return;

  styleElement = document.createElement('style');
  styleElement.setAttribute('data-relationship-styles', '');
  styleElement.textContent = `${getCelebrationOverlayStyles(STAGE_CSS_TOKENS)}\n${getCelebrationUnlocksStyles(STAGE_CSS_TOKENS)}\n${getJourneyPanelStyles(STAGE_CSS_TOKENS)}\n${getJourneyThemeStyles(STAGE_CSS_TOKENS)}`;
  document.head.appendChild(styleElement);
}

function handleStageChange(event: StageChangeEvent): void {
  createLogger('RelProgress').debug('[RelationshipProgress] Stage change:', event);
  showCelebration(event);
}

function hideCelebration(): void {
  celebrationOverlay?.classList.remove('visible');
}

export function initRelationshipProgressUI(): void {
  if (isInitialized) return;

  document.querySelectorAll('.relationship-celebration, .journey-panel').forEach((el) => el.remove());
  document.querySelectorAll('style[data-relationship-styles]').forEach((el) => el.remove());

  injectStyles();

  const unsubStage = relationshipStageService.onStageChange(handleStageChange);
  cleanupFns.push(unsubStage);

  celebrationOverlay = createCelebrationOverlayDom(hideCelebration);
  progressPanel = createProgressPanelDom(hideProgressPanel, (fn) => cleanupFns.push(fn));

  isInitialized = true;
  createLogger('RelProgress').debug('[RelationshipProgress] Initialized');
}

export function showCelebration(event: StageChangeEvent): void {
  if (!celebrationOverlay) return;
  renderCelebrationOverlay(celebrationOverlay, event);
}

export function showProgressPanel(): void {
  import('./journey.ui.js')
    .then(({ journeyUI }) => {
      journeyUI.open();
    })
    .catch(() => {
      window.dispatchEvent(new CustomEvent('ferni:open-journey'));
    });
}

export function hideProgressPanel(): void {
  import('./journey.ui.js')
    .then(({ journeyUI }) => {
      journeyUI.close();
    })
    .catch(() => {
      // Silent - modal might not be open
    });
}

export function toggleProgressPanel(): void {
  import('./journey.ui.js')
    .then(({ journeyUI }) => {
      journeyUI.toggle();
    })
    .catch(() => {
      window.dispatchEvent(new CustomEvent('ferni:open-journey'));
    });
}

export function dispose(): void {
  cleanupFns.forEach((fn) => fn());
  cleanupFns.length = 0;

  celebrationOverlay?.remove();
  progressPanel?.remove();
  styleElement?.remove();

  celebrationOverlay = null;
  progressPanel = null;
  styleElement = null;
  isInitialized = false;
}

export const relationshipProgressUI = {
  init: initRelationshipProgressUI,
  showCelebration,
  showProgress: showProgressPanel,
  hideProgress: hideProgressPanel,
  toggleProgress: toggleProgressPanel,
  dispose,
};

export function getRelationshipProgressUI() {
  return {
    show: showProgressPanel,
    hide: hideProgressPanel,
    toggle: toggleProgressPanel,
  };
}

export const initStageCelebration = initRelationshipProgressUI;
export const showStageCelebration = showCelebration;
export const hideStageCelebration = hideProgressPanel;
export const stageCelebration = relationshipProgressUI;
