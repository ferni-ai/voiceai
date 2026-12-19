import type { UpcomingOutreachItem } from '../upcoming-outreach-item.js';

export type ScheduledOutreach = UpcomingOutreachItem;

export interface OutreachCssTokens {
  durNormal: string;
  durFast: string;
  dur200: string;
  dur100: string;
  shadowModal: string;
  shadowItemHover: string;
  shadowReschedule: string;
  cBackdrop: string;
  cBgElevated: string;
  cBgElevatedAlt: string;
  cBgElevatedDark: string;
  cBgBase: string;
  cBorderSubtle: string;
  cBorder06: string;
  cHover05: string;
  cHover04: string;
  cHover08: string;
  cDarkItemBg: string;
  cTextPrimary: string;
  cTextSecondary: string;
  cTextMuted: string;
  cPersonaPrimary: string;
  cErrGlow10: string;
  cErrGlow20: string;
  cErrText: string;
  cWarnGlow10: string;
  cWarnText: string;
  cSuccessGlow10: string;
  cSuccessText: string;
  cInfoGlow10: string;
  cInfoText: string;
  cPersonaGlow10: string;
  fs10: string;
  fs11: string;
  fs12: string;
  fs13: string;
  fs14: string;
  fs15: string;
  fs16: string;
  fs18: string;
  fs24: string;
}

export interface OutreachOverlayHost {
  ensurePreviewStyles: () => void;
  trackedTimeout: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  onReload: () => Promise<void>;
}
