import { CALENDAR_BASE_STYLES } from "./styles-base.js";
import { CALENDAR_BASE_STYLES_2 } from "./styles-base-2.js";
import { CALENDAR_CONTROL_STYLES } from "./styles-controls.js";
import { CALENDAR_CONTROL_STYLES_2 } from "./styles-controls-2.js";
import { CALENDAR_PRACTICE_STYLES } from "./styles-practice.js";
import { CALENDAR_PRACTICE_STYLES_2 } from "./styles-practice-2.js";
import { CALENDAR_INSIGHTS_STYLES } from "./styles-insights.js";
import { CALENDAR_INSIGHTS_STYLES_2 } from "./styles-insights-2.js";
import { CALENDAR_THEME_STYLES } from "./styles-theme.js";
import { CALENDAR_THEME_STYLES_2 } from "./styles-theme-2.js";

export function getCalendarViewStyles(): string {
  return [
    CALENDAR_BASE_STYLES,
    CALENDAR_BASE_STYLES_2,
    CALENDAR_CONTROL_STYLES,
    CALENDAR_CONTROL_STYLES_2,
    CALENDAR_PRACTICE_STYLES,
    CALENDAR_PRACTICE_STYLES_2,
    CALENDAR_INSIGHTS_STYLES,
    CALENDAR_INSIGHTS_STYLES_2,
    CALENDAR_THEME_STYLES,
    CALENDAR_THEME_STYLES_2,
  ].join("\n");
}
