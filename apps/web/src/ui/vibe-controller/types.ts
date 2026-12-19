/**
 * Vibe Controller Types & Temperature Preferences
 *
 * @module vibe-controller/types
 */

export interface UserPreferences {
  temperatureUnit: 'fahrenheit' | 'celsius';
}

export interface VibePresetUI {
  id: string;
  name: string;
  icon: string;
  description: string;
  music?: {
    genre?: string;
    energy?: 'low' | 'medium' | 'high';
    playlist?: string;
  };
  lights?: {
    brightness: number;
    colorTemp: number;
    color?: string;
  };
  temperature?: {
    target: number;
    mode: 'home' | 'away' | 'sleep';
  };
}

export interface VibeState {
  activePreset: string | null;
  music: {
    playing: boolean;
    track?: string;
    artist?: string;
    volume: number;
  };
  lights: {
    connected: boolean;
    brightness: number;
    colorTemp: number;
    color?: string;
  };
  temperature: {
    connected: boolean;
    current: number;
    target: number;
    mode: string;
  };
}

export interface VibeControllerCallbacks {
  onClose?: () => void;
  onVibeChanged?: (preset: string) => void;
}

export interface VibePresetLightPalette {
  socialColor: string;
  gamingColor: string;
}

export interface VibeCssTokens {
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
  fs1: string;
  fs2: string;
  fs3: string;
  fs4: string;
  fs5: string;
  fs6: string;
  fs7: string;
  fs8: string;
  fs9: string;
  fs10: string;
  d1: string;
}

export interface LoadingState {
  fetchingState: boolean;
  activatingPreset: string | null;
  adjustingVolume: boolean;
  adjustingBrightness: boolean;
  adjustingColorTemp: boolean;
  adjustingTemperature: boolean;
  connectingLights: boolean;
  connectingThermostat: boolean;
}

export function createInitialVibeState(): VibeState {
  return {
    activePreset: null,
    music: { playing: false, volume: 50 },
    lights: { connected: false, brightness: 50, colorTemp: 4000 },
    temperature: { connected: false, current: 70, target: 70, mode: 'home' },
  };
}

export function createInitialLoadingState(): LoadingState {
  return {
    fetchingState: false,
    activatingPreset: null,
    adjustingVolume: false,
    adjustingBrightness: false,
    adjustingColorTemp: false,
    adjustingTemperature: false,
    connectingLights: false,
    connectingThermostat: false,
  };
}

export function getUserPreferences(): UserPreferences {
  try {
    const stored = localStorage.getItem('ferni_preferences');
    if (stored) {
      const prefs = JSON.parse(stored) as Partial<UserPreferences>;
      return {
        temperatureUnit: prefs.temperatureUnit ?? 'fahrenheit',
      };
    }
  } catch {
    // Ignore parse errors
  }
  return { temperatureUnit: 'fahrenheit' };
}

export function fahrenheitToCelsius(f: number): number {
  return Math.round(((f - 32) * 5) / 9);
}

export function formatTemperature(fahrenheit: number): string {
  const prefs = getUserPreferences();
  if (prefs.temperatureUnit === 'celsius') {
    return `${fahrenheitToCelsius(fahrenheit)}°C`;
  }
  return `${fahrenheit}°F`;
}

export function formatTargetTemperature(fahrenheit: number): string {
  const prefs = getUserPreferences();
  if (prefs.temperatureUnit === 'celsius') {
    return `${fahrenheitToCelsius(fahrenheit)}°`;
  }
  return `${fahrenheit}°`;
}
