/**
 * Validation and deployment helpers for the Agent Page Builder wizard.
 *
 * @module agent-page-builder/deploy
 */

import { t } from '../../i18n/index.js';
import { apiPost } from '../../utils/api.js';
import type { BuilderStep, PageBuilderConfig } from './types.js';

export function isStepValid(step: BuilderStep, config: Partial<PageBuilderConfig>): boolean {
  switch (step) {
    case 'agent':
      return !!(config.agent?.name && config.agent?.initials);
    case 'brand':
      return !!config.brand?.primary;
    case 'voice':
      return true;
    case 'preview':
      return !!config.subdomain;
    default:
      return false;
  }
}

export function generateSubdomain(agentName?: string): string {
  const name = agentName || 'agent';
  return name
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

export function validateAudioFile(file: File): string | null {
  const validTypes = ['audio/mpeg', 'audio/wav', 'audio/x-m4a', 'audio/mp4'];
  if (!validTypes.includes(file.type) && !file.name.match(/\.(mp3|wav|m4a)$/i)) {
    return t('agentPageBuilder.errorAudioFormat');
  }
  if (file.size > 50 * 1024 * 1024) {
    return t('agentPageBuilder.errorAudioSize');
  }
  return null;
}

export async function deployAgentPage(
  config: Partial<PageBuilderConfig>,
  subdomain: string,
  hasAudioFile: boolean
): Promise<{ url: string; siteId: string }> {
  const fullConfig = {
    agent: {
      ...config.agent,
      displayName: config.agent?.name?.split(' ')[0] || config.agent?.name,
    },
    brand: config.brand,
    voice: hasAudioFile ? { provider: 'cartesia' } : undefined,
    theme: 'zen',
    deployment: { environment: 'production' },
    seo: {
      title: `Meet ${config.agent?.name}`,
      description: config.agent?.description,
    },
  };

  const response = await apiPost<{
    success: boolean;
    url: string;
    siteId: string;
  }>('/api/sites/generate-and-deploy', {
    config: fullConfig,
    subdomain,
  });

  if (!response.ok || !response.data?.success) {
    throw new Error(response.error ?? 'Deployment failed');
  }

  return { url: response.data.url, siteId: response.data.siteId };
}
