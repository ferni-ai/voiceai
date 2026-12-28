/**
 * Life Context Dashboard Types, Icons & Helpers
 *
 * @module life-context-dashboard/types
 */

/** Domain stress indicator from backend */
export interface DomainStressIndicator {
  domain: 'sleep' | 'calendar' | 'finance' | 'goals' | 'relationships' | 'habits';
  stressLevel: number; // 0-1
  reason: string;
  sourcePersona: string;
}

/** Cross-domain pattern from backend */
export interface CrossDomainPattern {
  pattern: string;
  severity: 'low' | 'medium' | 'high';
  domains: string[];
  insight: string;
}

/** Synthesis trigger from backend */
export interface SynthesisTrigger {
  id: string;
  category: 'support' | 'celebration' | 'warning' | 'connection' | 'rest';
  priority: 'urgent' | 'high' | 'medium' | 'low';
  confidence: number;
  message: string;
  suggestedResponse: string;
  recommendedPersona?: string;
}

/** Life context snapshot from backend */
export interface LifeContextSnapshot {
  userId: string;
  timestamp: Date;
  stressIndicators: DomainStressIndicator[];
  patterns: CrossDomainPattern[];
  overallLoadScore: number; // 0-1
  wellbeingScore: number; // 0-1
  triggers?: SynthesisTrigger[];
}

export interface LifeContextDashboardState {
  data: LifeContextSnapshot | null;
  isLoading: boolean;
  error: string | null;
}

export interface LifeContextCssTokens {
  c1: string;
  c2: string;
  c3: string;
  c4: string;
  c5: string;
  c6: string;
  c7: string;
  c8: string;
  c9: string;
  c10: string;
  c11: string;
  c12: string;
  c13: string;
  c14: string;
  c15: string;
  c16: string;
  c17: string;
  s1: string;
  d1: string;
  d2: string;
  d3: string;
  d4: string;
  fs10: string;
  fs11: string;
  fs12: string;
  fs13: string;
  fs14: string;
  fs15: string;
  fs18: string;
  fs24: string;
  fs36: string;
}

export interface TriggerCategoryConfigItem {
  labelKey: string;
  color: string;
  bgColor: string;
}

export const DOMAIN_CONFIG: Record<
  string,
  { nameKey: string; icon: string; color: string; persona: string }
> = {
  sleep: {
    nameKey: 'lifeContext.domains.sleep',
    icon: 'moon',
    color: 'var(--color-maya)',
    persona: 'Maya',
  },
  calendar: {
    nameKey: 'lifeContext.domains.schedule',
    icon: 'calendar',
    color: 'var(--color-alex)',
    persona: 'Alex',
  },
  finance: {
    nameKey: 'lifeContext.domains.finances',
    icon: 'chart',
    color: 'var(--color-peter)',
    persona: 'Peter',
  },
  goals: {
    nameKey: 'lifeContext.domains.goals',
    icon: 'target',
    color: 'var(--color-jordan)',
    persona: 'Jordan',
  },
  relationships: {
    nameKey: 'lifeContext.domains.relationships',
    icon: 'heart',
    color: 'var(--color-nayan)',
    persona: 'Nayan',
  },
  habits: {
    nameKey: 'lifeContext.domains.habits',
    icon: 'repeat',
    color: 'var(--color-maya)',
    persona: 'Maya',
  },
};

export function buildTriggerCategoryConfig(
  tokens: LifeContextCssTokens
): Record<string, TriggerCategoryConfigItem> {
  return {
    support: {
      labelKey: 'lifeContext.triggerCategories.support',
      color: 'var(--color-ferni)',
      bgColor: tokens.c1,
    },
    celebration: {
      labelKey: 'lifeContext.triggerCategories.celebration',
      color: 'var(--color-jordan)',
      bgColor: tokens.c2,
    },
    warning: {
      labelKey: 'lifeContext.triggerCategories.warning',
      color: 'var(--color-maya)',
      bgColor: tokens.c3,
    },
    connection: {
      labelKey: 'lifeContext.triggerCategories.connection',
      color: 'var(--color-nayan)',
      bgColor: tokens.c4,
    },
    rest: {
      labelKey: 'lifeContext.triggerCategories.rest',
      color: 'var(--color-alex)',
      bgColor: tokens.c5,
    },
  };
}

export const ICONS: Record<string, string> = {
  moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>`,
  calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>`,
  chart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="20" x2="12" y2="10"></line><line x1="18" y1="20" x2="18" y2="4"></line><line x1="6" y1="20" x2="6" y2="16"></line></svg>`,
  target: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="6"></circle><circle cx="12" cy="12" r="2"></circle></svg>`,
  heart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>`,
  repeat: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`,
  layers: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>`,
  globe: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>`,
};

export function getStressLevel(value: number): 'low' | 'medium' | 'high' {
  if (value >= 0.7) return 'high';
  if (value >= 0.4) return 'medium';
  return 'low';
}

export function getScoreClass(value: number, inverse = false): string {
  const adjusted = inverse ? 1 - value : value;
  if (adjusted >= 0.6) return 'good';
  if (adjusted >= 0.35) return 'warning';
  return 'concern';
}

export function formatPercentage(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function formatPatternName(pattern: string): string {
  return pattern
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function formatTimestamp(date: Date): string {
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const minutes = Math.floor(diff / 60000);

  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
