/**
 * Style injection orchestrator for the Semantic Intelligence Panel.
 *
 * @module ui/semantic-intelligence/styles
 */

import { SEMANTIC_SHELL_STYLES } from './styles-shell.js';
import { SEMANTIC_INSIGHTS_LOOPS_STYLES } from './styles-insights-loops.js';
import { SEMANTIC_COMMITMENTS_RELATIONSHIPS_STYLES } from './styles-commitments-relationships.js';
import { SEMANTIC_PATTERNS_STYLES } from './styles-patterns.js';
import { SEMANTIC_COACHING_AWARENESS_STYLES } from './styles-coaching-awareness.js';
import { SEMANTIC_DEEP_ANALYSIS_STYLES } from './styles-deep-analysis.js';
import { SEMANTIC_TEASER_RESPONSIVE_STYLES } from './styles-teaser-responsive.js';

export function injectSemanticPanelStyles(): void {
  if (document.getElementById('semantic-intelligence-styles')) return;

  const style = document.createElement('style');
  style.id = 'semantic-intelligence-styles';
  style.textContent = [
    SEMANTIC_SHELL_STYLES,
    SEMANTIC_INSIGHTS_LOOPS_STYLES,
    SEMANTIC_COMMITMENTS_RELATIONSHIPS_STYLES,
    SEMANTIC_PATTERNS_STYLES,
    SEMANTIC_COACHING_AWARENESS_STYLES,
    SEMANTIC_DEEP_ANALYSIS_STYLES,
    SEMANTIC_TEASER_RESPONSIVE_STYLES,
  ].join('\n');
  document.head.appendChild(style);
}
