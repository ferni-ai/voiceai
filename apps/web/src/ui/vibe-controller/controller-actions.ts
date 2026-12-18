/**
 * Vibe Controller State & Device Action Controllers
 *
 * @module vibe-controller/controller-actions
 */

import { t } from '../../i18n/index.js';
import {
  activatePresetOnServer,
  fetchLightsStatus,
  fetchThermostatStatus,
  getMusicSnapshot,
  sendMusicControl,
  setLights,
  setThermostat,
  type MusicAction,
} from '../vibe-controller.api.js';
import { toast } from '../whisper.ui.js';
import { renderTemperatureSection } from './sections-climate.js';
import { renderLightsSection } from './sections-lights.js';
import { renderMusicSection, renderPresets } from './sections-presets-music.js';
import type { LoadingState, VibeControllerCallbacks, VibePresetUI, VibeState } from './types.js';

export function controlMusic(action: MusicAction, volume?: number): void {
  if (!sendMusicControl(action, volume)) {
    toast.info(t('vibe.musicNeedsCall', 'Music controls work during a conversation'));
  }
}

export async function fetchVibeState(state: VibeState): Promise<void> {
  const [lights, thermostat] = await Promise.all([fetchLightsStatus(), fetchThermostatStatus()]);
  state.music = { ...state.music, ...getMusicSnapshot() };
  if (lights) state.lights = { ...state.lights, ...lights };
  if (thermostat) {
    state.temperature = {
      connected: thermostat.connected,
      current: thermostat.current ?? state.temperature.current,
      target: thermostat.target ?? state.temperature.target,
      mode: thermostat.mode ?? state.temperature.mode,
    };
  }
}

export async function activateVibePreset(
  preset: VibePresetUI,
  state: VibeState,
  loadingState: LoadingState,
  callbacks: VibeControllerCallbacks,
  render: () => void
): Promise<void> {
  loadingState.activatingPreset = preset.id;
  render();
  toast.info(t('vibe.settingVibe', 'Setting {name} vibe...', { name: preset.name }));

  try {
    const result = await activatePresetOnServer(preset.id);
    if (!result) {
      toast.error(t('vibe.couldNotSetVibe', "Couldn't set that vibe. Try again?"));
    } else if (!result.applied) {
      toast.info(t('vibe.connectDevicesFirst', 'Connect your lights or thermostat first'));
    } else {
      state.activePreset = preset.id;
      if (result.lights && preset.lights) {
        state.lights = { ...state.lights, ...preset.lights };
      }
      if (result.temperature && preset.temperature) {
        state.temperature.target = preset.temperature.target;
      }
      toast.success(t('vibe.vibeSet', '{name} vibe set!', { name: preset.name }));
      callbacks.onVibeChanged?.(preset.id);
    }
  } finally {
    loadingState.activatingPreset = null;
    render();
  }
}

export async function setLightBrightness(brightness: number): Promise<void> {
  if (!(await setLights({ brightness }))) {
    toast.error(t('vibe.couldNotChangeLights', "Couldn't change the lights. Try again?"));
  }
}

export async function setLightColorTemp(colorTemp: number): Promise<void> {
  if (!(await setLights({ colorTemp }))) {
    toast.error(t('vibe.couldNotChangeLights', "Couldn't change the lights. Try again?"));
  }
}

export async function adjustVibeTemperature(
  delta: number,
  state: VibeState,
  loadingState: LoadingState,
  render: () => void
): Promise<void> {
  const newTarget = state.temperature.target + delta;
  loadingState.adjustingTemperature = true;
  render();

  try {
    if (await setThermostat(newTarget)) {
      state.temperature.target = newTarget;
    } else {
      toast.error(t('vibe.couldNotChangeTemp', "Couldn't change temperature. Try again?"));
    }
  } finally {
    loadingState.adjustingTemperature = false;
    render();
  }
}

export interface RenderVibeBodyOptions {
  state: VibeState;
  loadingState: LoadingState;
  callbacks: VibeControllerCallbacks;
  activityVibesExpanded: boolean;
  showingLightsSetup: boolean;
  showingThermostatSetup: boolean;
  onToggleActivityVibes: (expanded: boolean) => void;
  onSetLightsSetup: (showing: boolean) => void;
  onSetThermostatSetup: (showing: boolean) => void;
  onOpenSmartHome: () => Promise<void>;
  onConnectEcobee: () => Promise<void>;
  onRender: () => void;
}

export function renderVibeBody(content: Element, opts: RenderVibeBodyOptions): void {
  content.textContent = '';
  content.appendChild(
    renderPresets({
      state: opts.state,
      loadingState: opts.loadingState,
      activityVibesExpanded: opts.activityVibesExpanded,
      onToggleActivityVibes: opts.onToggleActivityVibes,
      onActivatePreset: (preset) =>
        activateVibePreset(preset, opts.state, opts.loadingState, opts.callbacks, opts.onRender),
    })
  );
  content.appendChild(renderMusicSection(opts.state, opts.loadingState, controlMusic));
  content.appendChild(
    renderLightsSection({
      state: opts.state,
      loadingState: opts.loadingState,
      showingSetup: opts.showingLightsSetup,
      onShowSetup: () => opts.onSetLightsSetup(true),
      onHideSetup: () => opts.onSetLightsSetup(false),
      onOpenSmartHome: opts.onOpenSmartHome,
      onSetBrightness: setLightBrightness,
      onSetColorTemp: setLightColorTemp,
    })
  );
  content.appendChild(
    renderTemperatureSection({
      state: opts.state,
      loadingState: opts.loadingState,
      showingSetup: opts.showingThermostatSetup,
      onShowSetup: () => opts.onSetThermostatSetup(true),
      onHideSetup: () => opts.onSetThermostatSetup(false),
      onConnectEcobee: opts.onConnectEcobee,
      onAdjustTemperature: (delta) =>
        adjustVibeTemperature(delta, opts.state, opts.loadingState, opts.onRender),
    })
  );
}
