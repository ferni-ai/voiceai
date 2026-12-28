/**
 * Shared types for Integrations Settings UI.
 *
 * @module ui/integrations-settings/types
 */

export interface IntegrationStatus {
  biometrics: {
    connected: boolean;
    platform: string | null;
  };
  calendar: {
    connected: boolean;
  };
  linkedin: {
    connected: boolean;
    profile?: {
      firstName: string;
      lastName: string;
      headline?: string;
    } | null;
  };
  banking: {
    connected: boolean;
    institution?: string | null;
  };
  socialGraph: {
    enabled: boolean;
    peopleTracked: number;
  };
}

export interface IntegrationCapabilities {
  stressAwareness: boolean;
  sleepAwareness: boolean;
  eventAnticipation: boolean;
  locationAwareness: boolean;
  careerAwareness: boolean;
  financialPrediction: boolean;
  relationshipInsights: boolean;
}

export interface IntegrationsUICallbacks {
  onConnectBiometrics?: (platform: string) => void;
  onDisconnectBiometrics?: () => void;
  onConnectCalendar?: () => void;
  onDisconnectCalendar?: () => void;
  onConnectLinkedIn?: () => void;
  onDisconnectLinkedIn?: () => void;
  onConnectBanking?: () => void;
  onDisconnectBanking?: () => void;
  onViewSocialGraph?: () => void;
  onClearSocialGraph?: () => void;
  onClose?: () => void;
}

export interface IntegrationsCssTokens {
  cBackdrop: string;
  cBgElevated: string;
  cBorder08: string;
  sCard: string;
  cAccentPrimary: string;
  cAccentSecondary: string;
  cTextPrimary: string;
  cTextSecondary: string;
  cBgTertiary: string;
  cBgSecondary: string;
  cPersonaTint: string;
  cBorder05: string;
  cSuccessBg: string;
  cSuccess: string;
  cTextMuted: string;
  cBorder20: string;
  cErrorBg: string;
  cError: string;
  cBorder10: string;
  fsBadge: string;
  cErrorDark: string;
  cDarkBackdrop: string;
  cDarkElevated: string;
  cDarkTextPrimary: string;
  cDarkTextSecondary: string;
  cDarkBgTertiary: string;
  cDarkBgSecondary: string;
  cDarkAccentSecondary: string;
  cDarkTextMuted: string;
  imp: string;
}
