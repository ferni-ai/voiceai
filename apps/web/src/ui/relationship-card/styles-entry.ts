import { REL_CARD_BASE_STYLES } from "./styles-base.js";
import { REL_CARD_BASE_STYLES_2 } from "./styles-base-2.js";
import { REL_CARD_CONTENT_STYLES } from "./styles.js";
import { REL_CARD_CONTENT_STYLES_2 } from "./styles-2.js";

export function getRelationshipCardStyles(): string {
  return [
    REL_CARD_BASE_STYLES,
    REL_CARD_BASE_STYLES_2,
    REL_CARD_CONTENT_STYLES,
    REL_CARD_CONTENT_STYLES_2,
  ].join("\n");
}

export function injectRelationshipCardStyles(): void {
  if (document.getElementById('relationship-card-styles')) return;
  const style = document.createElement('style');
  style.id = 'relationship-card-styles';
  style.textContent = getRelationshipCardStyles();
  document.head.appendChild(style);
}
