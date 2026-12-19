/**
 * Shared types for the Your People relationship hub UI.
 *
 * @module ui/your-people/types
 */

import type { Nudge } from '../your-people-nudges.js';

export interface Person {
  id: string;
  contactId: string;
  name: string;
  email?: string;
  phone?: string;
  relationship?: string;
  notes?: string;
  strengthScore?: number;
  strengthTrend?: 'growing' | 'stable' | 'fading';
  lastInteraction?: Date | string;
  daysSinceContact?: number;
  upcomingDate?: {
    type: string;
    label?: string;
    daysUntil: number;
  };
  needsAttention?: boolean;
  groups?: string[];
}

export interface PersonGroup {
  id: string;
  name: string;
  memberCount: number;
}

export interface YourPeopleState {
  isOpen: boolean;
  isLoading: boolean;
  error: string | null;
  people: Person[];
  nudges: Nudge[];
  groups: PersonGroup[];
  searchQuery: string;
  activeFilter: 'all' | 'attention' | 'recent';
}

export interface YourPeopleCssTokens {
  cBackdrop: string;
  cBgElevated: string;
  cBgElevatedPanel: string;
  cBorderSubtle: string;
  sPanel: string;
  cTextPrimary: string;
  cTextMuted: string;
  cBgHover: string;
  cPersonaPrimary: string;
  cBorderInput: string;
  sFocusSubtle: string;
  cTextMutedDark: string;
  cTextSecondary: string;
  cTint04: string;
  sFocusPersona: string;
  cPersonaSecondary: string;
  cErrorBg: string;
  cError: string;
  cHover04: string;
  cTint08: string;
  cBorderDashed: string;
  cTint03: string;
  cSecondaryBg: string;
  cSecondaryText: string;
  cSecondaryBorder: string;
  cSecondaryHoverBg: string;
  cWarning: string;
  cAccent: string;
  cAccentHover: string;
}

export interface YourPeopleFixedRules {
  eyebrow: string;
  nudgesHeader: string;
  nudgeBadgeMedium: string;
}

export interface YourPeopleEventHandlers {
  onClose: () => void;
  onRetry: () => void;
  onSearchChange: (query: string) => void;
  onFilterChange: (filter: YourPeopleState['activeFilter']) => void;
  onOpenPerson: (contactId: string) => void;
  onReload: () => void;
  isOpen: () => boolean;
}

export function createYourPeopleState(isOpen = false, isLoading = false): YourPeopleState {
  return {
    isOpen,
    isLoading,
    error: null,
    people: [],
    nudges: [],
    groups: [],
    searchQuery: '',
    activeFilter: 'all',
  };
}
