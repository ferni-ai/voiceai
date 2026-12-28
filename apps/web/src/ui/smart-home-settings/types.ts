/**
 * Smart Home Settings Types & Shared Constants
 *
 * @module smart-home-settings/types
 */

export interface IntegrationStatus {
  ecobee: {
    connected: boolean;
    thermostatName?: string;
    currentTemp?: number;
    targetTemp?: number;
    mode?: string;
    needsAuth?: boolean;
  };
  hue: {
    connected: boolean;
    bridgeIp?: string;
    lightCount?: number;
    lights?: Array<{ name: string; on: boolean }>;
  };
  lifx: {
    connected: boolean;
    lightCount?: number;
    lights?: Array<{ name: string; power: string }>;
  };
  sonos: {
    connected: boolean;
    speakerCount?: number;
    households?: number;
    primaryGroup?: string;
  };
}

export interface SmartHomeCallbacks {
  onConnected?: (integration: string) => void;
  onDisconnected?: (integration: string) => void;
  onClose?: () => void;
}

export type SetupFlowId = 'ecobee' | 'hue' | 'lifx' | 'sonos';

export type IconName =
  | 'close'
  | 'home'
  | 'thermometer'
  | 'lightbulb'
  | 'sun'
  | 'check'
  | 'link'
  | 'unlink'
  | 'chevronRight'
  | 'chevronLeft'
  | 'wifi'
  | 'sparkles'
  | 'speaker'
  | 'apple';

export interface SmartHomeCssTokens {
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

export interface MainViewActions {
  onOpenSiriShortcuts: () => void;
  onDisconnect: (id: string, name: string) => void;
  onStartSetup: (integration: SetupFlowId) => void;
}

export const NOT_CONNECTED: IntegrationStatus = {
  ecobee: { connected: false },
  hue: { connected: false },
  lifx: { connected: false },
  sonos: { connected: false },
};
