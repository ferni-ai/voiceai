/**
 * Household Manager Types & CSS Token Contract
 *
 * Shared data models, callback contracts, view routing types, and
 * facade-owned CSS token interface for the household manager UI.
 *
 * @module household-manager/types
 */

export interface HouseholdMember {
  userId: string;
  displayName: string;
  role: 'owner' | 'adult' | 'child' | 'guest';
  enrolledAt: string;
  lastSeen?: string;
  preferences?: {
    greeting?: string;
    persona?: string;
    voiceEnrolled?: boolean;
  };
}

export interface Household {
  id: string;
  name: string;
  members: HouseholdMember[];
  settings: {
    autoIdentify: boolean;
    requireReIdentification: boolean;
    guestMode: boolean;
    childSafeMode: boolean;
  };
}

export interface HouseholdManagerCallbacks {
  onMemberSelect?: (member: HouseholdMember) => void;
  onMemberAdded?: (member: HouseholdMember) => void;
  onMemberRemoved?: (userId: string) => void;
  onSettingsChanged?: (settings: Household['settings']) => void;
}

export interface AddMemberResult {
  member?: HouseholdMember;
  needsVoiceEnrollment?: boolean;
  error?: string;
}

export type HouseholdView = 'main' | 'create' | 'confirm-remove';

export interface HouseholdCssTokens {
  backdropBg: string;
  bgElevatedUpper: string;
  bgElevatedLower: string;
  borderSubtleModal: string;
  borderSubtleLow: string;
  borderSubtleMid: string;
  borderMedium: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  bgSubtleLow: string;
  bgSubtleMid: string;
  bgHoverLow: string;
  bgHoverMid: string;
  personaPrimary: string;
  personaSecondary: string;
  semanticError: string;
  semanticErrorHover: string;
  semanticErrorGlow: string;
  shadowModal: string;
  shadowFocusCreate: string;
  shadowFocusAdd: string;
  shadowFocusToggle: string;
  shadowToggleThumb: string;
  durSpin: string;
  fsXs: string;
  fsHint: string;
  fsSm: string;
  fsSub: string;
  fsMd: string;
  fsInput: string;
  fsLg: string;
  fsTitleSm: string;
  fsTitleLg: string;
}
