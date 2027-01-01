/**
 * Shared types for Mobile Delights UI modules.
 *
 * @module ui/mobile-delights/types
 */

export interface MobileDelightsConfig {
  /** Enable device tilt parallax */
  enableTiltParallax?: boolean;
  /** Enable tap-to-look interaction */
  enableTapToLook?: boolean;
  /** Enable pull-to-connect gesture */
  enablePullToConnect?: boolean;
  /** Enable haptic feedback */
  enableHaptics?: boolean;
  /** Enable double-tap immersive mode */
  enableImmersiveMode?: boolean;
  /** Enable ambient glow breathing */
  enableAmbientGlow?: boolean;
  /** Callback when connection is requested (from pull gesture) */
  onConnectRequest?: () => void;
  /** Callback when persona change is requested */
  onPersonaSwipe?: (direction: 'left' | 'right') => void;
}

export interface TiltState {
  enabled: boolean;
  hasPermission: boolean;
  beta: number; // Front-to-back tilt (-180 to 180)
  gamma: number; // Left-to-right tilt (-90 to 90)
  smoothBeta: number;
  smoothGamma: number;
}

export interface PullState {
  isTracking: boolean;
  startY: number;
  currentY: number;
  progress: number;
  isActivated: boolean;
}

export interface MobileDelightsCssTokens {
  personaPrimary: string;
  success: string;
  readyRingShadow: string;
  personaGlow: string;
  bgPrimary: string;
  fadeInHintAnim: string;
  fs11: string;
  fs12: string;
  fs14: string;
  fs35r: string;
  fs4r: string;
  fs45r: string;
  imp: string;
}

export type TrackedTimeoutFn = (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
