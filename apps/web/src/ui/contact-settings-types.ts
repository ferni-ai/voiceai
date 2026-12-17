/**
 * State types shared by the contact settings modal and its phone module, kept apart so
 * neither imports the other's types (no import cycle).
 *
 * @module ui/contact-settings-types
 */

/** What the user typed, kept across re-renders. Undefined = untouched, show the stored value. */
export interface Drafts {
  phone?: string;
  email?: string;
  preferredName?: string;
}

export interface ContactInfo {
  phone?: string;
  email?: string;
  phoneVerified?: boolean;
  emailVerified?: boolean;
  preferredName?: string;
  timezone?: string;
  quietHoursStart?: string; // "22:00"
  quietHoursEnd?: string; // "08:00"
  quietHoursEnabled?: boolean;
}

export interface ContactSettingsState {
  isOpen: boolean;
  isLoading: boolean;
  isSaving: boolean;
  isVerifying: boolean;
  verificationCode: string;
  pendingPhone: string;
  contactInfo: ContactInfo;
  drafts: Drafts;
  phoneInvalid: boolean;
  channels: string[]; // check-in channels besides in-app: 'sms' | 'call' | 'email'
  /** The server's outreach on/off (outreachEnabled); undefined until it answers. */
  reachOn?: boolean;
  /** Whether the saved quiet hours loaded; undefined until the load answers. */
  quiet?: 'loaded' | 'failed';
  /** The user changed a quiet time here: only then does Save send the window. */
  quietEdited?: boolean;
  /** "Send email as me" Gmail status; hidden unless server reports available (GMAIL_SEND_AS_USER=on). */
  gmailSend?: {
    available: boolean;
    connected: boolean;
    email: string | null;
  };
  error?: string;
  success?: string;
}
