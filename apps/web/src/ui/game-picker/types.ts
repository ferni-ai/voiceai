export interface GameOption {
  id: string;
  nameKey: string;
  descriptionKey: string;
  icon: string;
  difficulty: 'easy' | 'medium' | 'hard';
  duration: string;
  category: 'music' | 'text' | 'reflection';
}

export interface GamePickerCssTokens {
  cBgElevated: string;
  cBgElevatedAlt: string;
  cBorderSubtle: string;
  cTextPrimary: string;
  cTextSecondary: string;
  cTextMuted: string;
  cBorder: string;
  cPersonaPrimary: string;
  cReflectTint: string;
  cReflectBorder: string;
  shadowModal: string;
  fs11: string;
  fs12: string;
  fs13: string;
  fs14: string;
  fs15: string;
  fs16: string;
  fs24: string;
  fs28: string;
}
