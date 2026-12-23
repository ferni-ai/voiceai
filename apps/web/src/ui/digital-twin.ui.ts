/**
 * Digital Twin Experience UI
 *
 * Thin facade orchestrating Digital Twin onboarding & management and delegating
 * hero SVG artwork, views, click handling, and verbatim styles to ./digital-twin/.
 *
 * @module digital-twin.ui
 */

import { isCustomAgentsUiOn } from '../config/custom-agents-ui-flag.js';
import { t } from '../i18n/index.js';
import { type CustomAgent, listCustomAgents } from '../services/custom-agent.service.js';
import { createLogger } from '../utils/logger.js';
import { handleDigitalTwinClick } from './digital-twin/handlers.js';
import { buildHeroDefsAndFigure } from './digital-twin/hero-defs.js';
import { buildHeroTreeAndPortal } from './digital-twin/hero-scene.js';
import { getDigitalTwinCaptureStyles } from './digital-twin/styles-capture.js';
import { getDigitalTwinCardStyles } from './digital-twin/styles-cards.js';
import { getDigitalTwinCoreStyles } from './digital-twin/styles-core.js';
import type { DigitalTwinCssTokens, DigitalTwinHeroPalette } from './digital-twin/types.js';
import { buildDigitalTwinModalShell, renderDigitalTwinContent } from './digital-twin/views.js';
import { soundUI } from './sound.ui.js';

const log = createLogger('DigitalTwinUI');

const HERO_PALETTE: DigitalTwinHeroPalette = {
  bg0: '#fdfcfa',
  bg1: '#f8f5f0',
  bg2: '#f3efe8',
  fig0: '#3d3530',
  fig1: '#2c2520',
  trunk0: '#2d4a35',
  trunk1: '#3d5a35',
  trunk2: '#4a6741',
  leafA0: '#6b9a5a',
  leafB0: '#7aaa6a',
  leafB1: '#5a7a4a',
  leafC0: '#5a8a5a',
  wave0: '#a67a6a',
  wave1: '#8a9a6a',
  mirror0: '#d4ccc0',
  mirror1: '#a8a090',
  glow: '#c4a265',
  headHighlight: '#4a4540',
  mirrorFrame: '#b5a89a',
  pastBody: '#8a7a6a',
  pastHead: '#9a8a7a',
};

const DIGITAL_TWIN_CSS_TOKENS: DigitalTwinCssTokens = {
  cBackdrop: 'rgba(44, 37, 32, 0.75)',
  cBgElevatedUpper: '#FFFDFB',
  cBgElevated: '#fffdfb',
  cWarm08: 'rgba(44, 37, 32, 0.08)',
  cWarm10: 'rgba(44, 37, 32, 0.1)',
  cWarm20: 'rgba(44, 37, 32, 0.2)',
  cTextPrimary: '#2c2520',
  cTextSecondary: '#5a5048',
  cTextMuted: '#7a6f63',
  cAccent: '#3d5a45',
  cAccent08: 'rgba(61, 90, 69, 0.08)',
  cAccent10: 'rgba(61, 90, 69, 0.1)',
  cFerni: '#4a6741',
  cFerni08: 'rgba(74, 103, 65, 0.08)',
  cHeroBg0: '#fdfcfa',
  cHeroBg2: '#f3efe8',
  cBlack10: 'rgba(0, 0, 0, 0.1)',
  cStreak0: '#f59e0b',
  cStreak1: '#ea580c',
  shContainer: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  shHero:
    '\n      0 8px 40px rgba(74, 103, 65, 0.1),\n      0 4px 16px rgba(44, 37, 32, 0.06),\n      inset 0 1px 0 rgba(255, 255, 255, 0.6)',
  shHeroHover:
    '\n      0 12px 50px rgba(74, 103, 65, 0.14),\n      0 6px 20px rgba(44, 37, 32, 0.08),\n      inset 0 1px 0 rgba(255, 255, 255, 0.7)',
  shStreak: '0 2px 4px rgba(234, 88, 12, 0.3)',
  shCreateHover: '0 8px 16px -4px var(--color-accent-glow, rgba(61, 90, 69, 0.4))',
  shToggleKnob: '0 1px 3px rgba(0, 0, 0, 0.2)',
  shConsentHover: '0 4px 12px var(--color-accent-glow, rgba(61, 90, 69, 0.3))',
  eSpring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  d04: '0.4s',
  d08: '0.8s',
  fs11: '11px',
  fs12: '12px',
  fs13: '13px',
  fs14: '14px',
  fs15: '15px',
  fs16: '16px',
  fs20: '20px',
  imp: '!important',
};

let modal: HTMLElement | null = null;
let twins: CustomAgent[] = [];
let isLoading = false;

function getHeroIllustration(): string {
  return `${buildHeroDefsAndFigure(HERO_PALETTE)}\n${buildHeroTreeAndPortal(HERO_PALETTE)}`;
}

function getModalStyles(): string {
  return `${getDigitalTwinCoreStyles(DIGITAL_TWIN_CSS_TOKENS)}\n${getDigitalTwinCardStyles(DIGITAL_TWIN_CSS_TOKENS)}\n${getDigitalTwinCaptureStyles(DIGITAL_TWIN_CSS_TOKENS)}`;
}

function renderContent(): string {
  return renderDigitalTwinContent(isLoading, twins, getHeroIllustration());
}

function updateContent(): void {
  if (!modal) return;
  const content = modal.querySelector('.digital-twin-modal__content');
  if (content) content.innerHTML = renderContent();
}

function ensureModalExists(): HTMLElement {
  if (modal) return modal;

  if (!document.getElementById('digital-twin-styles')) {
    const styleEl = document.createElement('style');
    styleEl.id = 'digital-twin-styles';
    styleEl.textContent = getModalStyles();
    document.head.appendChild(styleEl);
  }

  modal = document.createElement('div');
  modal.className = 'digital-twin-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'digital-twin-title');
  modal.innerHTML = buildDigitalTwinModalShell(renderContent());

  modal.querySelector('.digital-twin-modal__backdrop')?.addEventListener('click', closeDigitalTwinUI);
  modal.querySelector('.digital-twin-modal__close')?.addEventListener('click', closeDigitalTwinUI);
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDigitalTwinUI();
  });
  modal.addEventListener('click', (e) => {
    void handleDigitalTwinClick(e, { closeModal: closeDigitalTwinUI, updateContent });
  });

  document.body.appendChild(modal);
  return modal;
}

export async function openDigitalTwinUI(): Promise<void> {
  const modalEl = ensureModalExists();

  isLoading = true;
  updateContent();

  modalEl.classList.add('open');
  document.body.style.overflow = 'hidden';
  soundUI.play('switch');

  try {
    const agents = await listCustomAgents();
    twins = agents.filter((a) => a.type === 'twin');
    isLoading = false;
    if (twins.length === 0 && !isCustomAgentsUiOn()) return closeDigitalTwinUI();
    updateContent();
    log.info(`Loaded ${twins.length} Digital Twins`);
  } catch (error) {
    log.error('Failed to load Digital Twins:', error);
    isLoading = false;
    twins = [];
    updateContent();
    const { toast } = await import('./whisper.ui.js');
    toast.error(t('toasts.couldNotLoadJournals'));
  }
}

export function closeDigitalTwinUI(): void {
  if (!modal) return;
  modal.classList.remove('open');
  document.body.style.overflow = '';
  soundUI.play('switch');
  twins = [];
  isLoading = false;
}

export function isDigitalTwinUIOpen(): boolean {
  return modal?.classList.contains('open') ?? false;
}

let keyboardShortcutInitialized = false;

export function initJournalingShortcut(): void {
  if (keyboardShortcutInitialized) return;
  keyboardShortcutInitialized = true;

  document.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement;
    const isTyping =
      target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;

    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.code === 'KeyJ' && !isTyping) {
      e.preventDefault();
      if (isDigitalTwinUIOpen()) closeDigitalTwinUI();
      else void openDigitalTwinUI();
    }
  });

  log.info('Journaling shortcut initialized (Cmd/Ctrl+J to open)');
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    modal?.remove();
    modal = null;
    keyboardShortcutInitialized = false;
    document.getElementById('digital-twin-styles')?.remove();
  });
}
