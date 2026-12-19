/**
 * Household Manager Shared State & Timeout Tracker
 *
 * Holds modal DOM reference, active household data, view routing state,
 * callbacks, logger, and tracked timeouts.
 *
 * @module household-manager/state
 */

import { createLogger } from '../../utils/logger.js';
import { createTimeoutTracker } from '../../utils/tracked-timeout.js';
import type {
  Household,
  HouseholdManagerCallbacks,
  HouseholdMember,
  HouseholdView,
} from './types.js';

export const householdLog = createLogger('HouseholdManager');

// FIX BUG: Track all setTimeout calls for proper cleanup
const { trackedTimeout } = createTimeoutTracker();
export { trackedTimeout };

export interface HouseholdRuntimeState {
  modal: HTMLElement | null;
  household: Household | null;
  callbacks: HouseholdManagerCallbacks;
  isLoading: boolean;
  currentView: HouseholdView;
  memberToRemove: HouseholdMember | null;
}

export const householdState: HouseholdRuntimeState = {
  modal: null,
  household: null,
  callbacks: {},
  isLoading: false,
  currentView: 'main',
  memberToRemove: null,
};
