/**
 * Shared types for Winter Solstice Moment UI.
 *
 * @module ui/winter-solstice/types
 */

export interface SolsticeContext {
  /** User's name for personalization */
  userName?: string;
  /** Number of conversations this year */
  conversationsThisYear?: number;
  /** Days since first conversation */
  daysSinceFirstChat?: number;
  /** Relationship stage: stranger | acquaintance | friend | trusted_advisor */
  relationshipStage?: string;
  /** Top topics discussed (for star constellation) */
  topTopics?: string[];
  /** Has the user unlocked any team members? */
  unlockedTeamMembers?: string[];
}

export interface SolsticeReflection {
  title: string;
  subtitle: string;
  reflection: string;
  promise: string;
}

export interface Star {
  x: number;
  y: number;
  size: number;
  brightness: number;
  label?: string;
  delay: number;
}

export interface MountainLayer {
  path: string;
  color: string;
  translateY: number;
}

export interface WinterSolsticeCssTokens {
  cSkyTop: string;
  cSkyMid: string;
  cHorizon: string;
  cDawnTop: string;
  cDawnMid: string;
  cDawnHorizon: string;
  cMountainFar: string;
  cMountainMid: string;
  cMountainNear: string;
  cSunCore: string;
  cSunMid: string;
  cSunOuter: string;
  cStar: string;
  cStarLabel: string;
  cConstellation: string;
  cFog: string;
  cSnow: string;
  tSky: string;
  sTitle: string;
  cCloseBg: string;
  sOrb: string;
  cOrbSheen: string;
  fsOrbInitial: string;
  sOrbInitial: string;
  fsStaticTitle: string;
  cStaticBtnBg: string;
  cStaticBtnBorder: string;
  cStaticBtnHover: string;
  fsOrbInitialMobile: string;
}
