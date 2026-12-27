/**
 * Support Ferni Icons & Tier Configuration
 *
 * Brand-compliant SVG icons, tier definitions, cost breakdown rows,
 * tip presets, and USD formatter.
 *
 * @module support-ferni/data
 */

import { formatCurrency } from '../../i18n/index.js';
import type { CostItem, TierInfo, TipAmount } from './types.js';

export const SUPPORT_ICONS = {
  heart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
  </svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>`,
  seed: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 22V12"/><path d="M12 12c0-3-2.5-5-6-5 0 3 2 6 6 6Z"/><path d="M12 8c0-3 2.5-5 6-5 0 3-2 6-6 6"/>
  </svg>`,
  sparkles: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/>
  </svg>`,
  infinity: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z"/>
  </svg>`,
  creditCard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/>
  </svg>`,
  users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
  </svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <polyline points="20 6 9 17 4 12"/>
  </svg>`,
  loader: `<svg class="support-ferni-spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
  </svg>`,
  externalLink: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" x2="21" y1="14" y2="3"/>
  </svg>`,
  compass: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>
  </svg>`,
  arrowRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>
  </svg>`,
};

export const DEFAULT_TIER: TierInfo = {
  id: 'free',
  nameKey: 'subscription.free',
  taglineKey: 'support.tiers.freeTagline',
  featureKeys: [
    'support.tiers.talkWheneverYouNeed',
    'subscriptionFeatures.community.features.heartToHearts',
    'subscriptionFeatures.community.features.fullMemory',
  ],
};

export const TIERS: TierInfo[] = [
  DEFAULT_TIER,
  {
    id: 'friend',
    nameKey: 'subscription.friend',
    taglineKey: 'support.tiers.friendTagline',
    monthlyUsd: 10,
    featureKeys: ['support.tiers.unlimitedTime', 'support.tiers.meetTeam', 'support.tiers.wall'],
  },
  {
    id: 'partner',
    nameKey: 'subscription.partner',
    taglineKey: 'support.tiers.patronTagline',
    monthlyUsd: 20,
    featureKeys: [
      'support.tiers.everythingAbove',
      'support.tiers.earlyAccess',
      'support.tiers.family',
    ],
  },
];

export const TIP_AMOUNTS: TipAmount[] = [
  { amount: 5, impactKey: 'support.impact.plantSeed' },
  { amount: 10, impactKey: 'support.impact.sponsorConversation' },
  { amount: 25, impactKey: 'support.impact.helpGetStarted' },
  { amount: 50, impactKey: 'support.impact.supportMission' },
];

export const COST_ITEMS: CostItem[] = [
  { labelKey: 'support.costTransparency.thinking', value: '~$0.03', delayMs: 0 },
  { labelKey: 'support.costTransparency.voice', value: '~$0.02', delayMs: 80 },
  { labelKey: 'support.costTransparency.infrastructure', value: '~$0.01', delayMs: 160 },
  { labelKey: 'support.costTransparency.total', value: '~$0.06', delayMs: 280, isTotal: true },
];

export const formatUsd = (n: number): string =>
  formatCurrency(n, 'USD', { maximumFractionDigits: 0 });
