/**
 * Agent Page Builder UI
 *
 * Thin facade orchestrating the multi-step wizard for creating and deploying
 * agent landing pages, delegating styles, step builders, DOM helpers, and
 * deployment logic to ./agent-page-builder/.
 *
 * @module agent-page-builder.ui
 */

import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { createLogger } from '../utils/logger.js';
import {
  deployAgentPage,
  generateSubdomain,
  isStepValid,
  validateAudioFile,
} from './agent-page-builder/deploy.js';
import {
  buildDialogHeader,
  buildProgressBar,
  buildStepHeader,
  createElement,
} from './agent-page-builder/dom-helpers.js';
import { buildAgentStep, buildBrandStep } from './agent-page-builder/step-identity-brand.js';
import {
  buildFooter,
  buildPreviewStep,
  buildVoiceStep,
} from './agent-page-builder/step-voice-preview.js';
import { getBuilderLayoutStyles } from './agent-page-builder/styles-layout.js';
import { getBuilderStepsStyles } from './agent-page-builder/styles-steps.js';
import {
  STEPS,
  type AgentBuilderCssTokens,
  type AgentConfig,
  type BrandConfig,
  type BuilderStep,
  type PageBuilderCallbacks,
  type PageBuilderConfig,
  type PresetColor,
  type StepRenderContext,
} from './agent-page-builder/types.js';
import { soundUI } from './sound.ui.js';
import { toast } from './whisper.ui.js';

export type { AgentConfig, BrandConfig, PageBuilderCallbacks, PageBuilderConfig };

const log = createLogger('AgentPageBuilder');
const DEFAULT_PRIMARY_COLOR = '#96151D';
const HEX_PLACEHOLDER = '#000000';

const PRESET_COLORS: readonly PresetColor[] = [
  { nameKey: 'agentPageBuilder.colorVanguardRed', value: DEFAULT_PRIMARY_COLOR },
  { nameKey: 'agentPageBuilder.colorForestGreen', value: '#2D5A27' },
  { nameKey: 'agentPageBuilder.colorOceanBlue', value: '#1E4D8C' },
  { nameKey: 'agentPageBuilder.colorRoyalPurple', value: '#a67a6a' }, // maya terracotta, not purple
  { nameKey: 'agentPageBuilder.colorSunsetOrange', value: '#D35400' },
  { nameKey: 'agentPageBuilder.colorSlateGray', value: '#34495E' },
];

const AGENT_BUILDER_CSS_TOKENS: AgentBuilderCssTokens = {
  overlayBg: 'rgba(0, 0, 0, 0.6)',
  focusRing: '0 0 0 3px var(--color-accent-primary-alpha-20)',
  spinDuration: '0.8s',
};

const STYLES = `${getBuilderLayoutStyles(AGENT_BUILDER_CSS_TOKENS)}${getBuilderStepsStyles(AGENT_BUILDER_CSS_TOKENS)}`;

export class AgentPageBuilder {
  private container: HTMLDivElement | null = null;
  private styleElement: HTMLStyleElement | null = null;
  private callbacks: PageBuilderCallbacks = {};
  private currentStep: BuilderStep = 'agent';
  private completedSteps: Set<BuilderStep> = new Set();
  private config: Partial<PageBuilderConfig> = {
    agent: { id: '', name: '', initials: '', tagline: '', description: '' },
    brand: { primary: PRESET_COLORS[0]?.value ?? DEFAULT_PRIMARY_COLOR },
    theme: 'zen',
  };
  private audioFile: File | null = null;
  private isDeploying = false;

  show(callbacks?: PageBuilderCallbacks): void {
    this.callbacks = callbacks ?? {};
    this.injectStyles();
    this.render();
    requestAnimationFrame(() => {
      this.container?.classList.add('visible');
    });
    soundUI.play('open');
    log.info('Page builder opened');
  }

  hide(): void {
    this.container?.classList.remove('visible');
    setTimeout(() => {
      this.cleanup();
    }, DURATION.NORMAL);
    soundUI.play('close');
    log.info('Page builder closed');
  }

  private injectStyles(): void {
    if (this.styleElement) return;
    this.styleElement = document.createElement('style');
    this.styleElement.textContent = STYLES;
    document.head.appendChild(this.styleElement);
  }

  private render(): void {
    this.cleanup();
    this.container = createElement('div', { className: 'page-builder-overlay' });

    const dialog = createElement('div', {
      className: 'page-builder',
      role: 'dialog',
      'aria-labelledby': 'builder-title',
    });

    const onClose = () => {
      this.hide();
      this.callbacks.onClose?.();
    };
    dialog.appendChild(buildDialogHeader(onClose));
    dialog.appendChild(this.renderProgress());

    const content = createElement('div', { className: 'builder-content' });
    this.buildStepContent(content);
    dialog.appendChild(content);

    const footer = createElement('footer', { className: 'builder-footer' });
    this.renderFooter(footer);
    dialog.appendChild(footer);

    this.container.appendChild(dialog);
    this.container.addEventListener('click', (e) => {
      if (e.target === this.container) onClose();
    });
    document.body.appendChild(this.container);
  }

  private renderProgress(): HTMLElement {
    return buildProgressBar(this.currentStep, this.completedSteps, (step) => {
      if (this.canNavigateTo(step)) {
        this.currentStep = step;
        this.updateContent();
      }
    });
  }

  private createStepContext(): StepRenderContext {
    return {
      config: this.config,
      presetColors: PRESET_COLORS,
      defaultPrimaryColor: DEFAULT_PRIMARY_COLOR,
      hexPlaceholder: HEX_PLACEHOLDER,
      audioFile: this.audioFile,
      updateColorSelection: (color) => this.updateColorSelection(color),
      handleAudioFile: (file) => this.handleAudioFile(file),
      clearAudioFile: () => {
        this.audioFile = null;
        this.updateContent();
      },
      goNext: () => this.goNext(),
      generateSubdomain: () => generateSubdomain(this.config.agent?.name),
    };
  }

  private buildStepContent(container: HTMLElement): void {
    container.replaceChildren();
    container.appendChild(buildStepHeader(this.currentStep));
    const ctx = this.createStepContext();
    if (this.currentStep === 'agent') buildAgentStep(container, ctx);
    else if (this.currentStep === 'brand') buildBrandStep(container, ctx);
    else if (this.currentStep === 'voice') buildVoiceStep(container, ctx);
    else if (this.currentStep === 'preview') buildPreviewStep(container, ctx);
  }

  private renderFooter(footer: HTMLElement): void {
    buildFooter(
      footer,
      this.currentStep,
      this.isDeploying,
      () => this.goBack(),
      () => this.goNext(),
      () => {
        void this.deploy();
      }
    );
  }

  private updateColorSelection(color: string): void {
    this.container?.querySelectorAll('.color-preset').forEach((p) => {
      p.classList.toggle('selected', p.getAttribute('data-color') === color);
    });
  }

  private handleAudioFile(file: File): void {
    const errorMessage = validateAudioFile(file);
    if (errorMessage) {
      toast.error(errorMessage);
      return;
    }
    this.audioFile = file;
    this.updateContent();
    toast.success(t('agentPageBuilder.successAudioAdded'));
  }

  private canNavigateTo(step: BuilderStep): boolean {
    if (STEPS.indexOf(step) < STEPS.indexOf(this.currentStep)) return true;
    return isStepValid(this.currentStep, this.config);
  }

  private goBack(): void {
    const currentIndex = STEPS.indexOf(this.currentStep);
    if (currentIndex > 0) {
      this.currentStep = STEPS[currentIndex - 1]!;
      this.updateContent();
      soundUI.play('click');
    }
  }

  private goNext(): void {
    if (!isStepValid(this.currentStep, this.config)) {
      toast.warning(t('agentPageBuilder.errorMissingFields'));
      return;
    }
    this.completedSteps.add(this.currentStep);
    const currentIndex = STEPS.indexOf(this.currentStep);
    if (currentIndex < STEPS.length - 1) {
      this.currentStep = STEPS[currentIndex + 1]!;
      this.updateContent();
      soundUI.play('click');
    }
  }

  private updateContent(): void {
    const progress = this.container?.querySelector('.builder-progress');
    const content = this.container?.querySelector('.builder-content');
    const footer = this.container?.querySelector('.builder-footer');
    if (progress) progress.replaceWith(this.renderProgress());
    if (content) this.buildStepContent(content as HTMLElement);
    if (footer) this.renderFooter(footer as HTMLElement);
  }

  private async deploy(): Promise<void> {
    if (this.isDeploying) return;
    const subdomain = this.config.subdomain || generateSubdomain(this.config.agent?.name);
    if (!subdomain) {
      toast.warning(t('agentPageBuilder.errorMissingUrl'));
      return;
    }
    this.isDeploying = true;
    this.updateContent();
    try {
      const { url, siteId } = await deployAgentPage(this.config, subdomain, !!this.audioFile);
      soundUI.play('success');
      toast.success(t('agentPageBuilder.successDeployed'));
      this.callbacks.onDeployed?.(url, siteId);
      this.hide();
      log.info({ url, siteId }, 'Page deployed successfully');
    } catch (error) {
      const message = error instanceof Error ? error.message : t('agentPageBuilder.deployFailed');
      log.error({ error: message }, 'Deployment failed');
      toast.error(message);
    } finally {
      this.isDeploying = false;
      this.updateContent();
    }
  }

  private cleanup(): void {
    this.container?.remove();
    this.container = null;
  }
}

export const pageBuilder = new AgentPageBuilder();

export function showPageBuilder(callbacks?: PageBuilderCallbacks): void {
  pageBuilder.show(callbacks);
}
