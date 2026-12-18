/**
 * Avatar Soul Shared State, Types & Constants
 *
 * @module avatar-soul/state
 */

import { FIBONACCI_DURATION } from '../../config/animation-constants.js';
import type { gsap } from '../../utils/gsap-setup.js';
import { createTimeoutTracker } from '../../utils/tracked-timeout.js';

export const { trackedTimeout, clearAll: clearAllSoulTimeouts } = createTimeoutTracker();

export interface PupilState {
  size: number;
  targetSize: number;
  dilationSpeed: number;
  lastUpdate: number;
}

export interface GazeState {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  isThinking: boolean;
  saccadeTimer: ReturnType<typeof setTimeout> | null;
  lastSaccade: number;
}

export interface ShimmerState {
  isActive: boolean;
  angle: number;
  intensity: number;
  highlightX: number;
  highlightY: number;
}

export interface GlowState {
  baseRadius: number;
  currentRadius: number;
  bleedAmount: number;
  color: string;
  pulsePhase: number;
}

export interface EnergyState {
  level: number;
  targetLevel: number;
  userEnergy: number;
  matchStrength: number;
}

export interface RelationshipState {
  warmth: number;
  depth: number;
  totalInteractions: number;
  lastInteraction: number;
}

export interface SoulState {
  isInitialized: boolean;
  reducedMotion: boolean;
  pupil: PupilState;
  gaze: GazeState;
  shimmer: ShimmerState;
  glow: GlowState;
  energy: EnergyState;
  relationship: RelationshipState;
  grainPhase: number;
  anticipationActive: boolean;
  comfortPulseActive: boolean;
  protectiveMode: boolean;
}

export const PHI = 1.618033988749;

/** Radius (in % of the avatar) the glow layer is laid out at; see .soul-glow-bleed. */
export const GLOW_BLEED_MAX_RADIUS = 90;

export const SOUL_TIMING = {
  PUPIL_DILATION_FAST: 150,
  PUPIL_DILATION_SLOW: 400,
  PUPIL_CONTRACTION: 300,
  SACCADE_MIN_INTERVAL: 2000,
  SACCADE_MAX_INTERVAL: 5000,
  SACCADE_DURATION: 50,
  GLANCE_AWAY_DURATION: 800,
  RETURN_GAZE_DURATION: 400,
  SHIMMER_CYCLE: 3000,
  SHIMMER_HIGHLIGHT_SPEED: 2000,
  GLOW_BLEED_TRANSITION: 600,
  GLOW_PULSE_CYCLE: FIBONACCI_DURATION.F10,
  ANTICIPATION_LEAD_TIME: 150,
  ANTICIPATION_SHIMMER_DURATION: 200,
  MEMORY_SPARK_DURATION: 300,
  MEMORY_SPARK_FADE: 500,
  COMFORT_PULSE_DURATION: FIBONACCI_DURATION.F11,
  COMFORT_PULSE_INTERVAL: 3000,
  ENERGY_MATCH_SMOOTHING: 0.15,
  ENERGY_UPDATE_INTERVAL: 500,
  GROWTH_CELEBRATION_DURATION: 1200,
} as const;

export const PUPIL_SIZES = {
  CONTRACTED: 0.7,
  NEUTRAL: 1.0,
  INTERESTED: 1.15,
  CONNECTED: 1.25,
  DILATED: 1.35,
} as const;

export const GLOW_COLORS = {
  NEUTRAL: 'var(--color-ferni-glow)',
  WARM: 'var(--cinematic-glow-warm)',
  CONCERNED: 'var(--color-maya-glow)',
  EXCITED: 'var(--color-jordan-glow)',
  CALM: 'var(--color-peter-glow)',
  PROTECTIVE: 'var(--color-jack-glow)',
} as const;

export const soulState: SoulState = {
  isInitialized: false,
  reducedMotion: false,
  pupil: {
    size: 1.0,
    targetSize: 1.0,
    dilationSpeed: SOUL_TIMING.PUPIL_DILATION_SLOW,
    lastUpdate: 0,
  },
  gaze: {
    x: 0,
    y: 0,
    targetX: 0,
    targetY: 0,
    isThinking: false,
    saccadeTimer: null,
    lastSaccade: 0,
  },
  shimmer: {
    isActive: true,
    angle: 0,
    intensity: 0.6,
    highlightX: 0.3,
    highlightY: -0.3,
  },
  glow: {
    baseRadius: 40,
    currentRadius: 40,
    bleedAmount: 0,
    color: GLOW_COLORS.NEUTRAL,
    pulsePhase: 0,
  },
  energy: {
    level: 0.5,
    targetLevel: 0.5,
    userEnergy: 0.5,
    matchStrength: 0.6,
  },
  relationship: {
    warmth: 0.3,
    depth: 0,
    totalInteractions: 0,
    lastInteraction: Date.now(),
  },
  grainPhase: 0,
  anticipationActive: false,
  comfortPulseActive: false,
  protectiveMode: false,
};

export interface SoulDomRefs {
  avatarElement: HTMLElement | null;
  avatarContainer: HTMLElement | null;
  readonly pupilElement: HTMLElement | null;
  readonly irisShimmerElement: HTMLElement | null;
  glowBleedElement: HTMLElement | null;
  grainOverlay: HTMLElement | null;
  memorySparkElement: HTMLElement | null;
  comfortPulseElement: HTMLElement | null;
  stopPulseOnHold: (() => void) | null;
  anticipationRing: HTMLElement | null;
  growthCelebrationElement: HTMLElement | null;
  warmthBloomElement: HTMLElement | null;
}

export const soulDom: SoulDomRefs = {
  avatarElement: null,
  avatarContainer: null,
  pupilElement: null,
  irisShimmerElement: null,
  glowBleedElement: null,
  grainOverlay: null,
  memorySparkElement: null,
  comfortPulseElement: null,
  stopPulseOnHold: null,
  anticipationRing: null,
  growthCelebrationElement: null,
  warmthBloomElement: null,
};

export interface SoulRuntimeHandles {
  pupilTimeline: gsap.core.Timeline | null;
  gazeTimeline: gsap.core.Timeline | null;
  glowTimeline: gsap.core.Timeline | null;
  energyMatchingInterval: ReturnType<typeof setInterval> | null;
  readonly animationFrame: number | null;
  readonly shimmerFrame: number | null;
  readonly glowFrame: number | null;
}

export const soulHandles: SoulRuntimeHandles = {
  pupilTimeline: null,
  gazeTimeline: null,
  glowTimeline: null,
  energyMatchingInterval: null,
  animationFrame: null,
  shimmerFrame: null,
  glowFrame: null,
};
