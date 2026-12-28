/**
 * Dev Panel Shared Runtime State & Helpers
 *
 * Holds mutable panel state, override values, timeout tracking,
 * toast feedback, and refresh registration without creating circular imports.
 */

import type { RelationshipStage } from '../../services/relationship-stage.service.js';
import { createLogger } from '../../utils/logger.js';
import { createTimeoutTracker } from '../../utils/tracked-timeout.js';
import { devPanelMayEnable } from '../dev-panel-gate.js';
import { toast } from '../whisper.ui.js';

export const log = createLogger('DevPanel');

export const { trackedTimeout, clearAll: clearAllTimeouts } = createTimeoutTracker();

export const DEV_PANEL_AUTO = import.meta.env.VITE_DEV_PANEL_AUTO === 'true';

// Clean up any previously stored admin keys (security improvement)
// Dev panel now requires URL param each time, no persistent access
try {
  localStorage.removeItem('ferni_admin_key');
} catch {
  // Ignore localStorage errors
}

export const DEV_MODE_ENABLED = devPanelMayEnable();

export type DevTier = 'free' | 'friend' | 'partner';

export interface DevPanelRuntimeState {
  panel: HTMLElement | null;
  isVisible: boolean;
  styleElement: HTMLStyleElement | null;
  tierOverride: DevTier | null;
  stageOverride: RelationshipStage | null;
  conversationsOverride: number | null;
}

export const devPanelState: DevPanelRuntimeState = {
  panel: null,
  isVisible: false,
  styleElement: null,
  tierOverride: null,
  stageOverride: null,
  conversationsOverride: null,
};

let refreshPanelCallback: (() => void) | null = null;

export function registerRefreshPanel(callback: () => void): void {
  refreshPanelCallback = callback;
}

export function requestRefreshPanel(): void {
  refreshPanelCallback?.();
}

export function showDevToast(message: string, type: 'info' | 'success' | 'error' = 'info'): void {
  if (type === 'success') {
    toast.success(message);
  } else if (type === 'error') {
    toast.error(message);
  } else {
    toast.info(message);
  }
}

export function getDevOverrides(): {
  tier: DevTier | null;
  stage: RelationshipStage | null;
  conversations: number | null;
} {
  return {
    tier: devPanelState.tierOverride,
    stage: devPanelState.stageOverride,
    conversations: devPanelState.conversationsOverride,
  };
}

export function isDevMode(): boolean {
  return DEV_MODE_ENABLED;
}
