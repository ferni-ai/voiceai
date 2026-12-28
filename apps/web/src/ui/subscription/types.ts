/**
 * Subscription UI Types & Style Token Contract
 *
 * @module subscription/types
 */

export interface SubscriptionTier {
  id: 'free' | 'friend' | 'partner';
  name: string;
  description: string;
  /** @deprecated Use priceInSmallestUnit for multi-currency support */
  priceInCents?: number;
  /** Price in currency's smallest unit (cents, yen, etc.) - from API */
  priceInSmallestUnit?: number;
  /** @deprecated Use price for multi-currency support */
  priceDisplay?: string;
  /** Formatted price string with currency symbol - from API */
  price?: string;
  /** Currency code (USD, EUR, JPY, etc.) */
  currency?: string;
  conversationsPerMonth: number | null;
  features: string[];
  popular?: boolean;
}

export interface SubscriptionStatus {
  enabled?: boolean;
  tier: 'free' | 'friend' | 'partner';
  tierName?: string;
  status: string;
  usage: {
    tier?: string;
    usage?: {
      period: string;
      conversationCount: number;
      minutesTalked: number;
      lastUpdated?: string;
    };
    conversationsRemaining: number | null;
    minutesRemaining?: number | null;
    canStartConversation: boolean;
    statusMessage?: string;
    approachingLimit?: boolean;
    atLimit?: boolean;
  };
  canStartConversation?: boolean;
  conversationsRemaining?: number | null;
  approaching?: boolean;
  upgradePrompt?: string | null;
  canUpgrade?: boolean;
  prices?: Array<{ tier: string; name: string; priceInCents: number; description: string }>;
  /** Where the plan is billed (server-derived); only 'stripe' can use the Stripe portal. */
  billingSource?: 'stripe' | 'app_store' | 'none';
}

export interface SubscriptionConfig {
  enabled: boolean;
  stripePublishableKey: string | null;
  tiers: SubscriptionTier[];
}

export interface SubscriptionCssTokens {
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
  c18: string;
  c19: string;
  c20: string;
  c21: string;
  c22: string;
  c23: string;
  c24: string;
  c25: string;
  c26: string;
  sh1: string;
  sh2: string;
  sh3: string;
  sh4: string;
  sh5: string;
  sh6: string;
  sh7: string;
  d0: string;
  d1: string;
  d2: string;
  fs1: string;
  fs2: string;
  fs3: string;
  fs4: string;
  fs5: string;
  fs6: string;
  fs7: string;
}
