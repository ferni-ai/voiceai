/**
 * Types for the Edit Person Details UI
 *
 * @module ui/edit-person/types
 */

export type RelationshipType =
  | 'family'
  | 'friend'
  | 'colleague'
  | 'mentor'
  | 'acquaintance'
  | 'other';

export interface PersonData {
  id: string;
  contactId: string;
  name: string;
  aliases?: string[];
  relationship?: RelationshipType;
  email?: string;
  phone?: string;
  howWeMet?: string;
  notes?: string;
  interests?: string[];
  sensitiveTopics?: string[];
  preferredChannel?: 'call' | 'text' | 'email' | 'in_person';
  bestTimeToReach?: string;
}

export interface EditPersonOptions {
  person: PersonData;
  onSuccess?: (data: PersonData) => void;
  onClose?: () => void;
  onDelete?: () => void;
  /** Open on this tab, e.g. 'context' for the notes */
  initialTab?: EditPersonState['activeTab'];
}

export interface EditPersonState {
  isOpen: boolean;
  person: PersonData | null;
  name: string;
  relationship: RelationshipType;
  email: string;
  phone: string;
  howWeMet: string;
  notes: string;
  interests: string;
  sensitiveTopics: string;
  preferredChannel: string;
  bestTimeToReach: string;
  isSubmitting: boolean;
  activeTab: 'basic' | 'preferences' | 'context';
  showDeleteConfirm: boolean;
}

export interface EditPersonCallbacks {
  onSuccess?: (data: PersonData) => void;
  onClose?: () => void;
  onDelete?: () => void;
}

export interface EditPersonCssTokens {
  backdropBg: string;
  modalBg: string;
  modalBorder: string;
  modalShadow: string;
  border08: string;
  border06: string;
  border12: string;
  border15: string;
  textPrimary: string;
  textMuted: string;
  textMutedHover: string;
  textSecondary: string;
  bgTertiary06: string;
  bgTertiary04: string;
  bgElevated: string;
  personaPrimary: string;
  personaSecondary: string;
  personaTint: string;
  focusRingShadow: string;
  textareaFontRule: string;
  errorColor: string;
  errorHoverBg: string;
}
