/**
 * Dev Panel Core Account, Tier, Stage, Team, Roster & Quick Actions Sections
 */

import {
  STAGE_NAMES,
  type RelationshipStage,
} from '../../../services/relationship-stage.service.js';
import { rosterPreferences } from '../../../services/roster-preferences.service.js';
import { TEAM_MEMBERS, teamUnlockService } from '../../../services/team-unlock.service.js';
import { ICONS } from '../icons.js';
import type { DevTier } from '../state.js';

export interface AccountSectionsParams {
  deviceId: string | undefined;
  conversationsCount: number;
  daysSinceFirstMeeting: number;
  currentStreak: number;
  tier: DevTier;
  stage: RelationshipStage;
}

function renderStateTierStageSections(params: AccountSectionsParams): string {
  const { deviceId, conversationsCount, daysSinceFirstMeeting, currentStreak, tier, stage } =
    params;
  const stages: RelationshipStage[] = [
    'first-meeting',
    'getting-started',
    'building-trust',
    'established',
    'deep-partnership',
  ];

  return `
      <!-- Current State -->
      <section class="dev-section">
        <h3 class="dev-section__title">Current State</h3>
        <div class="dev-info-grid">
          <div class="dev-info">
            <span class="dev-info__label">Device ID</span>
            <span class="dev-info__value">${deviceId?.slice(0, 12)}...</span>
          </div>
          <div class="dev-info">
            <span class="dev-info__label">Conversations</span>
            <span class="dev-info__value">${conversationsCount}</span>
          </div>
          <div class="dev-info">
            <span class="dev-info__label">Days</span>
            <span class="dev-info__value">${daysSinceFirstMeeting}</span>
          </div>
          <div class="dev-info">
            <span class="dev-info__label">Streak</span>
            <span class="dev-info__value">${currentStreak}</span>
          </div>
        </div>
      </section>

      <!-- Subscription Tier -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.zap} Subscription Tier</h3>
        <div class="dev-tier-buttons" role="button" tabindex="0">
          <button aria-label="Free" class="dev-tier-btn ${tier === 'free' ? 'dev-tier-btn--active' : ''}" data-tier="free">Free</button>
          <button aria-label="Friend ($9.99)" class="dev-tier-btn ${tier === 'friend' ? 'dev-tier-btn--active' : ''}" data-tier="friend">Friend ($9.99)</button>
          <button aria-label="Partner ($19.99)" class="dev-tier-btn ${tier === 'partner' ? 'dev-tier-btn--active' : ''}" data-tier="partner">Partner ($19.99)</button>
        </div>
      </section>

      <!-- Relationship Stage -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.heart} Relationship Stage</h3>
        <div class="dev-stage-buttons" role="button" tabindex="0">
          ${stages
            .map(
              (s) => `
              <button class="dev-stage-btn ${stage === s ? 'dev-stage-btn--active' : ''}" data-stage="${s}">
                ${STAGE_NAMES[s]}
              </button>
            `
            )
            .join('')}
        </div>
      </section>
  `;
}

function renderTeamRosterQuickActionsSections(): string {
  return `
      <!-- Team Members -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.users} Team Members</h3>
        <div class="dev-team-grid">
          ${TEAM_MEMBERS.map((member) => {
            const status = teamUnlockService.getMemberStatus(member.id);
            return `
              <div class="dev-team-member ${status.unlocked ? 'dev-team-member--unlocked' : ''}">
                <div class="dev-team-member__info">
                  <span class="dev-team-member__name">${member.displayName}</span>
                  <span class="dev-team-member__role">${member.role}</span>
                </div>
                <div class="dev-team-member__status">${status.unlocked ? ICONS.unlock : ICONS.lock}</div>
                <button class="dev-team-member__celebrate" data-member="${member.id}" title="Test celebration">${ICONS.sparkles}</button>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <!-- Roster Preferences -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.users} Roster View</h3>
        <p class="dev-section__desc">Control which team members appear in roster</p>
        <div class="dev-roster-controls">
          <button aria-label="Show all members" class="dev-roster-btn ${rosterPreferences.getPreferences().showAllMembers ? 'dev-roster-btn--active' : ''}" data-roster="show-all">${ICONS.users} Show All Members</button>
          <button aria-label="Minimal roster" class="dev-roster-btn" data-roster="show-minimal">${ICONS.user} Minimal (Ferni Only)</button>
          <button aria-label="Refresh" class="dev-roster-btn" data-roster="reset">${ICONS.refresh} Reset Preferences</button>
        </div>
      </section>

      <!-- Quick Actions -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.zap} Quick Actions</h3>
        <div class="dev-actions" role="button" tabindex="0">
          <button aria-label="Unlock All Members" class="dev-action-btn" data-action="unlock-all">${ICONS.unlock} Unlock All Members</button>
          <button aria-label="Refresh" class="dev-action-btn" data-action="reset">${ICONS.refresh} Reset Everything</button>
          <button aria-label="+ Add 5 Conversations" class="dev-action-btn" data-action="add-conversations">+ Add 5 Conversations</button>
          <button aria-label="Test Limit Modal" class="dev-action-btn" data-action="trigger-limit">Test Limit Modal</button>
          <button aria-label="Test Upgrade Modal" class="dev-action-btn" data-action="trigger-upgrade">Test Upgrade Modal</button>
        </div>
      </section>
  `;
}

export function renderAccountSections(params: AccountSectionsParams): string {
  return [renderStateTierStageSections(params), renderTeamRosterQuickActionsSections()].join('\n');
}
