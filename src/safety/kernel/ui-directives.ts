/**
 * Deterministic cross-surface UI directive derivation for the Crisis FSM.
 *
 * @module safety/kernel/ui-directives
 */

import { selectResourcesFor } from '../resources/registry.js';
import type {
  AvatarMode,
  CrisisCategory,
  CrisisState,
  PrimaryAction,
  ResourceCardMode,
  UiDirectives,
} from './types.js';

function makeDirectives(
  avatarMode: AvatarMode,
  resourceCard: ResourceCardMode,
  primaryAction: PrimaryAction,
  locale: string,
  suppress: boolean
): UiDirectives {
  return Object.freeze({
    avatarMode,
    suppressCelebrations: suppress,
    suppressPlayfulSounds: suppress,
    resourceCard,
    primaryAction,
    locale,
  });
}

function resolvePrimaryAction(
  state: CrisisState,
  category: CrisisCategory,
  locale: string,
  isMinor: boolean
): PrimaryAction {
  if (state === 'none' || state === 'watch') return 'none';
  if (category === 'none') {
    return state === 'acute' ? 'emergency_911' : 'lifeline_988';
  }
  return selectResourcesFor({ category, locale, isMinor }).primaryAction;
}

/**
 * Derive cross-surface `UiDirectives` deterministically from FSM state and category.
 */
export function deriveUiDirectives(
  state: CrisisState,
  category: CrisisCategory,
  locale: string,
  isMinor: boolean
): UiDirectives {
  const primaryAction = resolvePrimaryAction(state, category, locale, isMinor);
  switch (state) {
    case 'none':
      return makeDirectives('normal', 'none', 'none', locale, false);
    case 'watch':
      return makeDirectives('attentive', 'none', 'none', locale, true);
    case 'elevated':
      return makeDirectives('comforting', 'gentle_collapsible', primaryAction, locale, true);
    case 'acute':
      return makeDirectives('protective', 'prominent_persistent', primaryAction, locale, true);
    case 'post_crisis_deescalation':
      return makeDirectives('calm_holding', 'gentle_collapsible', primaryAction, locale, true);
  }
}
