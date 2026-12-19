/**
 * Shared types and step metadata for the Agent Page Builder wizard.
 *
 * @module agent-page-builder/types
 */

export interface AgentConfig {
  id: string;
  name: string;
  displayName?: string;
  initials: string;
  tagline: string;
  description: string;
}

export interface BrandConfig {
  primary: string;
  secondary?: string;
  fontFamily?: string;
}

export interface PageBuilderConfig {
  agent: AgentConfig;
  brand: BrandConfig;
  theme: 'zen' | 'dark';
  subdomain?: string;
}

export type BuilderStep = 'agent' | 'brand' | 'voice' | 'preview';

export interface PageBuilderCallbacks {
  onClose?: () => void;
  onDeployed?: (url: string, siteId: string) => void;
}

export interface PresetColor {
  nameKey: string;
  value: string;
}

export interface AgentBuilderCssTokens {
  overlayBg: string;
  focusRing: string;
  spinDuration: string;
}

export interface StepRenderContext {
  config: Partial<PageBuilderConfig>;
  presetColors: readonly PresetColor[];
  defaultPrimaryColor: string;
  hexPlaceholder: string;
  audioFile: File | null;
  updateColorSelection: (color: string) => void;
  handleAudioFile: (file: File) => void;
  clearAudioFile: () => void;
  goNext: () => void;
  generateSubdomain: () => string;
}

export const STEPS: BuilderStep[] = ['agent', 'brand', 'voice', 'preview'];

// Display text is an i18n key, translated where it is rendered (the locale loads after this module).
export const STEP_LABELS: Record<BuilderStep, string> = {
  agent: 'agentPageBuilder.stepAgent',
  brand: 'agentPageBuilder.stepBrand',
  voice: 'agentPageBuilder.stepVoice',
  preview: 'agentPageBuilder.stepPreview',
};

export const STEP_DESCRIPTIONS: Record<BuilderStep, string> = {
  agent: 'agentPageBuilder.descAgent',
  brand: 'agentPageBuilder.descBrand',
  voice: 'agentPageBuilder.descVoice',
  preview: 'agentPageBuilder.descPreview',
};
