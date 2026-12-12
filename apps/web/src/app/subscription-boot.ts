/**
 * Lazy bootstrap for the subscription UI and header badge.
 *
 * Keeps the 55 KB subscription modal and its status polling out of the
 * initial entry chunk while sharing static imports cleanly with
 * `subscription-badge.ui.ts`.
 *
 * @module app/subscription-boot
 */

export { initSubscriptionBadge, subscriptionBadgeUI } from '../ui/subscription-badge.ui.js';
export {
  initSubscriptionUI,
  loadStatus,
  showLimitReachedModal,
  showUpgradeModal,
  showUsageIndicator,
} from '../ui/subscription.ui.js';
