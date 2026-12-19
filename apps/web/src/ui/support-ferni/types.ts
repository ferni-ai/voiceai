/**
 * Support Ferni Types
 *
 * Shared tier metadata, tip amount definitions, and verbatim CSS token table
 * for the Support Ferni modal.
 *
 * @module support-ferni/types
 */

export interface TierInfo {
  id: 'free' | 'friend' | 'partner';
  nameKey: string;
  taglineKey: string;
  monthlyUsd?: number;
  featureKeys: string[];
}

export interface TipAmount {
  amount: number;
  impactKey: string;
}

export interface CostItem {
  labelKey: string;
  value: string;
  delayMs: number;
  isTotal?: boolean;
}

export interface SupportCssTokens {
  backdrop: string;
  cardBg: string;
  cardBorder: string;
  cardShadow: string;
  closeBg: string;
  closeColor: string;
  focusRingShadow: string;
  tierHoverShadow: string;
  highlightBgEnd: string;
  highlightBorder: string;
  highlightHoverEnd: string;
  costTotalEnd: string;
  plantHoverShadow: string;
  plantActiveShadow: string;
  journeyBgStart: string;
  journeyBorder: string;
  journeyHoverShadow: string;
  durCardEnter: string;
  durBreathe: string;
  durTierReveal: string;
  durCostReveal: string;
  durSpin: string;
  durZero: string;
  fs075: string;
  fs08125: string;
  fs0875: string;
  fs09: string;
  fs09375: string;
  fs1: string;
  fs1125: string;
  fs125: string;
  fs15: string;
  fs175: string;
  imp: string;
  tierFeaturesClass: string;
}
