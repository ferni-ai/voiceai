/**
 * Roadmap Panel Styles Aggregator
 */

import { ROADMAP_ALLOCATOR_STYLES } from './styles-allocator.js';
import { ROADMAP_CARDS_STYLES } from './styles-cards.js';
import { ROADMAP_DETAIL_STYLES } from './styles-detail.js';
import { ROADMAP_RECOMMENDATIONS_STYLES } from './styles-recommendations.js';
import { ROADMAP_SHELL_STYLES } from './styles-shell.js';
import { ROADMAP_STATUS_STYLES } from './styles-status.js';
import { ROADMAP_SUGGESTION_STYLES } from './styles-suggestion.js';
import { ROADMAP_THEME_CORE_STYLES } from './styles-theme-core.js';
import { ROADMAP_THEME_FORMS_STYLES } from './styles-theme-forms.js';
import { ROADMAP_VOTING_STYLES } from './styles-voting.js';

export function getRoadmapPanelStyles(): string {
  return [
    ROADMAP_SHELL_STYLES,
    ROADMAP_STATUS_STYLES,
    ROADMAP_CARDS_STYLES,
    ROADMAP_DETAIL_STYLES,
    ROADMAP_VOTING_STYLES,
    ROADMAP_ALLOCATOR_STYLES,
    ROADMAP_RECOMMENDATIONS_STYLES,
    ROADMAP_SUGGESTION_STYLES,
    ROADMAP_THEME_CORE_STYLES,
    ROADMAP_THEME_FORMS_STYLES,
  ].join('\n');
}
