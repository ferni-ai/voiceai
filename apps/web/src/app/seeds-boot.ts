/**
 * Starts the seeds modules, only while VITE_SEEDS is on (config/seeds-flag.ts).
 */

import { isSeedsOn } from '../config/seeds-flag.js';

type SafeInit = (name: string, init: () => void | Promise<void>) => void;

export function initSeeds(safeInit: SafeInit): void {
  if (!isSeedsOn()) return;
  // Earn seeds through natural engagement; the server ledger, once it keeps seeds
  safeInit('SeedsEconomy', async () => {
    (await import('../services/seeds-economy.service.js')).initSeedsEconomy();
  });
  safeInit('SeedsLedger', async () => {
    (await import('../services/seeds-ledger.service.js')).watchServerSeeds();
  });
  // Balance display and toast notifications
  safeInit('SeedsDisplay', async () => {
    (await import('../ui/seeds-display.ui.js')).initSeedsDisplay();
  });
  safeInit('SeedsToast', async () => {
    (await import('../ui/seeds-toast.ui.js')).initSeedsToast();
  });
}
