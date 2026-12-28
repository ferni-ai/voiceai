/**
 * Dev Panel Proactive Outreach, Dashboards & Tools, and Narrative System Sections
 */

import {
  ADMIN_UTILITY_LINKS,
  CORE_DASHBOARD_LINKS,
  FEATURE_TOOL_LINKS,
  INFRASTRUCTURE_DASHBOARD_LINKS,
  MODEL_AND_VOICE_DASHBOARD_LINKS,
  renderDashboardLinks,
} from '../dashboard-links.js';
import { ICONS } from '../icons.js';

function renderOutreachAndDashboardsSections(): string {
  return `
      <!-- Proactive Outreach Testing -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.send} Proactive Outreach</h3>
        <p class="dev-section__desc">Test proactive outreach channels and triggers</p>

        <div class="dev-outreach-status" id="dev-outreach-status">
          <div class="dev-outreach-status-row">
            <span>Status:</span>
            <span id="outreach-status-value">Ready</span>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Test Channels</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Confirm" class="dev-expression-btn dev-expression-btn--outreach dev-expression-btn--primary" data-outreach="check-config" title="Check if phone/email is configured">${ICONS.search} Check Config</button>
            <button aria-label="Test SMS" class="dev-expression-btn dev-expression-btn--outreach" data-outreach="test-sms" title="Send test SMS">${ICONS.smartphone} Test SMS</button>
            <button aria-label="Test Email" class="dev-expression-btn dev-expression-btn--outreach" data-outreach="test-email" title="Send test email">${ICONS.mail} Test Email</button>
            <button aria-label="Test Call" class="dev-expression-btn dev-expression-btn--outreach" data-outreach="test-call" title="Make test call">${ICONS.phone} Test Call</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Trigger Types & View Data</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Copy" class="dev-expression-btn dev-expression-btn--outreach" data-outreach="trigger-commitment" title="Commitment check-in">${ICONS.clipboard} Commitment</button>
            <button aria-label="Emotional" class="dev-expression-btn dev-expression-btn--outreach" data-outreach="trigger-emotional" title="Emotional support">${ICONS.heart} Emotional</button>
            <button aria-label="Celebration" class="dev-expression-btn dev-expression-btn--outreach" data-outreach="trigger-celebration" title="Celebration">${ICONS.party} Celebration</button>
            <button aria-label="Thinking of You" class="dev-expression-btn dev-expression-btn--outreach" data-outreach="trigger-thinking" title="Thinking of you">${ICONS.messageCircle} Thinking of You</button>
            <button aria-label="Copy" class="dev-expression-btn dev-expression-btn--outreach" data-outreach="view-pending" title="View pending outreach">${ICONS.clipboard} Pending</button>
            <button aria-label="History" class="dev-expression-btn dev-expression-btn--outreach" data-outreach="view-history" title="View outreach history">${ICONS.scroll} History</button>
            <button aria-label="Context" class="dev-expression-btn dev-expression-btn--outreach" data-outreach="view-context" title="View caller context">${ICONS.brain} Context</button>
            <button aria-label="Timing" class="dev-expression-btn dev-expression-btn--outreach" data-outreach="view-timing" title="View timing patterns">${ICONS.alarm} Timing</button>
          </div>
        </div>
      </section>

      <!-- Dashboards & Tools -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.target} Dashboards & Tools</h3>
        <p class="dev-section__desc">Quick access to all monitoring dashboards</p>

        <div class="dev-subsection">
          <span class="dev-label">Core Dashboards</span>
          <div class="dev-dashboard-links">${renderDashboardLinks(CORE_DASHBOARD_LINKS)}</div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Models & Voice</span>
          <div class="dev-dashboard-links">${renderDashboardLinks(MODEL_AND_VOICE_DASHBOARD_LINKS)}</div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Infrastructure</span>
          <div class="dev-dashboard-links">${renderDashboardLinks(INFRASTRUCTURE_DASHBOARD_LINKS)}</div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Capabilities & Tools</span>
          <div class="dev-dashboard-links">
            ${renderDashboardLinks(FEATURE_TOOL_LINKS)}
            <button aria-label="EvalOps" class="dev-dashboard-link" data-action="open-evalops" title="EvalOps Dashboard (Cmd+Shift+E)">${ICONS.target} EvalOps</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Admin & Utilities</span>
          <div class="dev-dashboard-links">
            ${renderDashboardLinks(ADMIN_UTILITY_LINKS)}
            <button aria-label="BTH Analytics" class="dev-dashboard-link" data-action="open-bth-analytics" title="Better Than Human Analytics">${ICONS.heart} BTH Analytics</button>
          </div>
        </div>
      </section>
  `;
}

function renderNarrativeSection(): string {
  return `
      <!-- Narrative System -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.heart} Narrative System</h3>
        <p class="dev-section__desc">Test story beats, arcs, and emotional journeys</p>

        <div class="dev-narrative-stats" id="dev-narrative-stats">
          <div class="dev-info-grid">
            <div class="dev-info"><span class="dev-info__label">Sessions</span><span class="dev-info__value" id="narrative-sessions">0</span></div>
            <div class="dev-info"><span class="dev-info__label">Streak</span><span class="dev-info__value" id="narrative-streak">0</span></div>
            <div class="dev-info"><span class="dev-info__label">Turn Count</span><span class="dev-info__value" id="narrative-turns">0</span></div>
            <div class="dev-info"><span class="dev-info__label">Speaking</span><span class="dev-info__value" id="narrative-speaking">-</span></div>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Journey & Conversation Beats</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="First Launch" class="dev-expression-btn dev-expression-btn--narrative" data-beat="first_launch" title="First launch">${ICONS.star} First Launch</button>
            <button aria-label="Welcome Back" class="dev-expression-btn dev-expression-btn--narrative" data-beat="welcome_back" title="Welcome back">${ICONS.hand} Welcome Back</button>
            <button aria-label="Streak" class="dev-expression-btn dev-expression-btn--narrative" data-beat="streak_continues" title="Streak">${ICONS.flame} Streak</button>
            <button aria-label="Connected" class="dev-expression-btn dev-expression-btn--narrative" data-beat="connected" title="Connected">${ICONS.sparkles} Connected</button>
            <button aria-label="Volume" class="dev-expression-btn dev-expression-btn--narrative" data-beat="user_starts_speaking" title="Caller speaking">${ICONS.speaker} Caller Speaks</button>
            <button aria-label="Thinking" class="dev-expression-btn dev-expression-btn--narrative" data-beat="thinking" title="Thinking">${ICONS.thinking} Thinking</button>
            <button aria-label="Ferni Speaks" class="dev-expression-btn dev-expression-btn--narrative" data-beat="ferni_starts_speaking" title="Ferni speaking">${ICONS.chat} Ferni Speaks</button>
            <button aria-label="Pause" class="dev-expression-btn dev-expression-btn--narrative" data-beat="long_pause" title="Long pause">${ICONS.pause} Long Pause</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Emotional, Achievements & Special Beats</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Empathy" class="dev-expression-btn dev-expression-btn--narrative" data-beat="empathy_moment" title="Empathy">${ICONS.heart} Empathy</button>
            <button aria-label="Vulnerable" class="dev-expression-btn dev-expression-btn--narrative" data-beat="user_vulnerable" title="Vulnerable">${ICONS.hugging} Vulnerable</button>
            <button aria-label="Frustrated" class="dev-expression-btn dev-expression-btn--narrative" data-beat="user_frustrated" title="Frustrated">${ICONS.angry} Frustrated</button>
            <button aria-label="Sad" class="dev-expression-btn dev-expression-btn--narrative" data-beat="user_sad" title="Sad">${ICONS.frown} Sad</button>
            <button aria-label="Small Win" class="dev-expression-btn dev-expression-btn--narrative" data-beat="small_win" title="Small win">${ICONS.star} Small Win</button>
            <button aria-label="Big Win" class="dev-expression-btn dev-expression-btn--narrative" data-beat="big_win" title="Big win">${ICONS.trophy} Big Win</button>
            <button aria-label="Breakthrough" class="dev-expression-btn dev-expression-btn--narrative" data-beat="breakthrough" title="Breakthrough">${ICONS.lightbulb} Breakthrough</button>
            <button aria-label="Milestone" class="dev-expression-btn dev-expression-btn--narrative" data-beat="milestone_reached" title="Milestone">${ICONS.target} Milestone</button>
            <button aria-label="Persona Intro" class="dev-expression-btn dev-expression-btn--narrative" data-beat="persona_introduced" title="Persona intro">${ICONS.drama} Persona Intro</button>
            <button aria-label="Team Unlock" class="dev-expression-btn dev-expression-btn--narrative" data-beat="team_unlock" title="Team unlock">${ICONS.unlock} Team Unlock</button>
            <button aria-label="Birthday" class="dev-expression-btn dev-expression-btn--narrative" data-beat="birthday" title="Birthday">${ICONS.cake} Birthday</button>
            <button aria-label="Morning" class="dev-expression-btn dev-expression-btn--narrative" data-beat="morning_greeting" title="Morning">${ICONS.sun} Morning</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Story Arcs</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Breakthrough Arc" class="dev-expression-btn dev-expression-btn--arc" data-arc="breakthrough" title="Breakthrough arc">${ICONS.lightbulb} Breakthrough Arc</button>
            <button aria-label="Deep Convo Arc" class="dev-expression-btn dev-expression-btn--arc" data-arc="deep_conversation" title="Deep conversation">${ICONS.hugging} Deep Convo Arc</button>
            <button aria-label="Goal Complete Arc" class="dev-expression-btn dev-expression-btn--arc" data-arc="goal_completion" title="Goal completion">${ICONS.target} Goal Complete Arc</button>
            <button aria-label="Support Arc" class="dev-expression-btn dev-expression-btn--arc" data-arc="frustration_support" title="Frustration support">${ICONS.heart} Support Arc</button>
          </div>
        </div>
      </section>
  `;
}

export function renderOutreachNarrativeSections(): string {
  return [renderOutreachAndDashboardsSections(), renderNarrativeSection()].join('\n');
}
