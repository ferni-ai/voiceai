import { SETTINGS_CORE_STYLES } from "./styles-core.js";
import { SETTINGS_CORE_STYLES_2 } from "./styles-core-2.js";
import { SETTINGS_CONTROL_STYLES } from "./styles-controls.js";
import { SETTINGS_CONTROL_STYLES_2 } from "./styles-controls-2.js";
import { SETTINGS_THEME_STYLES } from "./styles-theme.js";
import { SETTINGS_THEME_STYLES_2 } from "./styles-theme-2.js";

export function getSettingsMenuStyles(): string {
  return [
    SETTINGS_CORE_STYLES,
    SETTINGS_CORE_STYLES_2,
    SETTINGS_CONTROL_STYLES,
    SETTINGS_CONTROL_STYLES_2,
    SETTINGS_THEME_STYLES,
    SETTINGS_THEME_STYLES_2,
  ].join("\n");
}
