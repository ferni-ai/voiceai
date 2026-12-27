/**
 * Shared types for Apple Health Settings UI.
 *
 * @module ui/apple-health-settings/types
 */

export interface SleepSummary {
  inBed: number;
  asleep: number;
  awake: number;
  rem: number;
  deep: number;
  core: number;
  quality?: number;
}

export interface ActivitySummary {
  steps: number;
  distance: number;
  activeEnergy: number;
  exerciseMinutes: number;
  standHours: number;
}

export interface HeartSummary {
  resting?: number;
  average?: number;
  min?: number;
  max?: number;
  hrv?: number;
}

export interface AppleHealthStatus {
  connected: boolean;
  deviceName?: string;
  lastSync?: string;
}

export interface AppleHealthSummary {
  date: string;
  sleep?: SleepSummary;
  activity?: ActivitySummary;
  heart?: HeartSummary;
  steps?: number;
  mindfulMinutes?: number;
}

export interface AppleHealthSettingsCallbacks {
  onDisconnected?: () => void;
  onClose?: () => void;
}

export interface AppleHealthCssTokens {
  cBackdrop: string;
  cBgElevated: string;
  cBorder08: string;
  cBrandPrimary: string;
  cBrandSecondary: string;
  cTextPrimary: string;
  cBgTertiary: string;
  cBrandPrimary20: string;
  cBrandSecondary20: string;
  cBgSecondary: string;
  cBrandPrimary30: string;
  cBrandSecondary30: string;
  animSpin: string;
  cErrorBg: string;
  cDarkElevated: string;
  cDarkTextPrimary: string;
  cDarkBgSecondary: string;
}
