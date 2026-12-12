/**
 * Starts the seeds modules, only while VITE_SEEDS is on (config/seeds-flag.ts).
 *
 * Uses dynamic imports inside the gate so none of the cut seeds UIs/services
 * ship in the initial entry bundle when seeds are disabled.
 */

import { isSeedsOn } from '../config/seeds-flag.js';

type SafeInit = (name: string, init: () => void) => void;

export function initSeeds(safeInit: SafeInit): Promise<void> {
  if (!isSeedsOn()) return Promise.resolve();
  return Promise.all([
    import('../services/seeds-economy.service.js'),
    import('../services/seeds-ledger.service.js'),
    import('../ui/seeds-display.ui.js'),
    import('../ui/seeds-toast.ui.js'),
  ]).then(([economy, ledger, display, toast]) => {
    safeInit('SeedsEconomy', () => economy.initSeedsEconomy());
    safeInit('SeedsLedger', () => ledger.watchServerSeeds());
    safeInit('SeedsDisplay', () => display.initSeedsDisplay());
    safeInit('SeedsToast', () => toast.initSeedsToast());
  });
}
