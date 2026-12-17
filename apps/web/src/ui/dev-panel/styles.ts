/**
 * Dev Panel Style Injector
 *
 * Composes modular design-token stylesheet sections into `#dev-panel-styles`.
 */

import { devPanelState } from './state.js';
import { buildControlStyles } from './styles/controls.js';
import { buildDiagnosticsStyles } from './styles/diagnostics.js';
import { buildEffectStyles } from './styles/effects.js';
import { buildLayoutStyles } from './styles/layout.js';
import { buildShellStyles } from './styles/shell.js';

export function injectDevPanelStyles(): void {
  if (document.getElementById('dev-panel-styles')) return;

  const styleElement = document.createElement('style');
  styleElement.id = 'dev-panel-styles';
  styleElement.textContent = [
    buildShellStyles(),
    buildLayoutStyles(),
    buildControlStyles(),
    buildEffectStyles(),
    buildDiagnosticsStyles(),
  ].join('\n');

  devPanelState.styleElement = styleElement;
  document.head.appendChild(styleElement);
}
