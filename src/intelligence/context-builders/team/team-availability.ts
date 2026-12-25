/**
 * Team availability
 *
 * Which core team members a user has unlocked, for the handoff tools. The context
 * builder that injected this into the prompt has been removed.
 *
 * @see src/services/team-unlocks.ts for unlock logic
 */

import {
  getTeamUnlockState,
  TEAM_MEMBERS,
  type TeamMemberId,
} from '../../../services/team-unlocks.js';
import { ALIAS_TO_CANONICAL } from '../../../personas/persona-ids.js';

// ============================================================================
// HELPERS
// ============================================================================

const TEAM_MEMBER_IDS: ReadonlySet<string> = new Set(TEAM_MEMBERS.map((m) => m.memberId));

/**
 * The team member an ID or alias names ('maya-santos', 'maya', 'Maya_Santos',
 * 'spend-save'), or null. Exact lookup only: IDs used to match by substring in
 * both directions, so '' or 'n' matched 'ferni' and counted as unlocked for
 * every user, and legacy IDs like 'spend-save' matched no one.
 */
export function teamMemberIdOf(id: string): TeamMemberId | null {
  const key = id.trim().toLowerCase().replace(/_/g, '-');
  if (!key) return null;
  const canonical = Object.hasOwn(ALIAS_TO_CANONICAL, key) ? ALIAS_TO_CANONICAL[key] : key;
  return TEAM_MEMBER_IDS.has(canonical) ? (canonical as TeamMemberId) : null;
}

/**
 * Check if an agent ID is a core team member (not a marketplace agent).
 */
export function isCoreTeamMember(agentId: string): boolean {
  return teamMemberIdOf(agentId) !== null;
}

/**
 * Check if a specific team member is available for handoff.
 *
 * Honors BYPASS_TEAM_UNLOCKS env var for testing/demo:
 * - "all" or "true"     → All members unlocked
 * - "1", "2", "3", etc. → First N members unlocked
 * - "maya,peter"        → Specific members unlocked
 */
export function isTeamMemberUnlocked(
  memberId: string,
  userProfile: import('../../../types/user-profile.js').UserProfile | null,
  tier: 'free' | 'friend' | 'partner' = 'free'
): boolean {
  const id = teamMemberIdOf(memberId);
  if (!id) return false;
  // Use the centralized bypass logic from team-unlocks.ts
  // This ensures consistent behavior across all unlock checks
  return getTeamUnlockState(userProfile, tier).unlockedMembers.includes(id);
}

/**
 * Get the teaser message for a locked team member.
 */
export function getLockedMemberTeaser(memberId: string): string | null {
  const id = teamMemberIdOf(memberId);
  return TEAM_MEMBERS.find((m) => m.memberId === id)?.teaserMessage || null;
}
