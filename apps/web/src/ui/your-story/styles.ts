import { YOUR_STORY_CORE_STYLES } from "./styles-core.js";
import { YOUR_STORY_CORE_STYLES_2 } from "./styles-core-2.js";
import { YOUR_STORY_SECTION_STYLES } from "./styles-sections.js";
import { YOUR_STORY_SECTION_STYLES_2 } from "./styles-sections-2.js";
import { YOUR_STORY_VIZ_STYLES } from "./styles-visualizations.js";
import { YOUR_STORY_VIZ_STYLES_2 } from "./styles-visualizations-2.js";
import { YOUR_STORY_RESPONSIVE_STYLES } from "./styles-responsive.js";

export function getYourStoryStyles(): string {
  return [
    YOUR_STORY_CORE_STYLES,
    YOUR_STORY_CORE_STYLES_2,
    YOUR_STORY_SECTION_STYLES,
    YOUR_STORY_SECTION_STYLES_2,
    YOUR_STORY_VIZ_STYLES,
    YOUR_STORY_VIZ_STYLES_2,
    YOUR_STORY_RESPONSIVE_STYLES,
  ].join("\n");
}

export function injectYourStoryStyles(): HTMLStyleElement {
  const existing = document.getElementById('your-story-styles') as HTMLStyleElement | null;
  if (existing) return existing;
  const styleElement = document.createElement('style');
  styleElement.id = 'your-story-styles';
  styleElement.textContent = getYourStoryStyles();
  document.head.appendChild(styleElement);
  return styleElement;
}
