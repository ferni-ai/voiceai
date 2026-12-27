/**
 * The hub's flag-gated panels, mounted after the hub content renders:
 * "Ferni's on it" done reports (on-it-done-reports.ui.ts) and Promises
 * (hub-promises.ui.ts). Each panel checks its own flag.
 *
 * @module ui/hub-panels
 */

import { mountPromisesSection } from './hub-promises.ui.js';
import { mountOnItDoneReportsSection } from './on-it-done-reports.ui.js';

export function mountHubPanels(content: Element, options: { onStartTalk?: () => void }): void {
  void mountOnItDoneReportsSection(content);
  void mountPromisesSection(content, options);
}
