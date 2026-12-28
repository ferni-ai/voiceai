/**
 * Group Coaching Types
 *
 * Shared session models, callback contracts, and CSS token interfaces for the
 * Group Coaching modal.
 *
 * @module group-coaching/types
 */

export type GroupSessionType = 'family' | 'couple' | 'team' | 'peer_support';
export type GroupSessionStatus = 'waiting' | 'active' | 'paused' | 'ended';

export interface GroupSession {
  id: string;
  type: GroupSessionType;
  hostUserId: string;
  status: GroupSessionStatus;
  participants: Array<{
    userId: string;
    displayName: string;
    role: string;
    isActive: boolean;
  }>;
  createdAt: string;
  startedAt?: string;
}

export interface GroupCoachingCallbacks {
  onClose?: () => void;
  onSessionCreated?: (session: GroupSession) => void;
  onSessionJoined?: (session: GroupSession) => void;
}

export interface SessionTypeInfo {
  id: GroupSessionType;
  name: string;
  icon: string;
  description: string;
  maxParticipants: number;
}

export interface GroupCoachingCssTokens {
  overlayBg: string;
  elevatedBg: string;
  accentPrimary: string;
  accentSecondary: string;
  warningBg: string;
  successBg: string;
  midnightElevatedBg: string;
  midnightTextPrimary: string;
  midnightBgSecondary: string;
  backFontSize: string;
  spinDuration: string;
  imp: string;
}
