/**
 * Dev Panel Ferni EQ, Connection/Audio, Messages, Modals, Environment, Easter Eggs & State Sections
 */

import { ICONS } from '../icons.js';

export interface DiagnosticsSectionsParams {
  connection: string;
  activePersonaId: string;
  isMuted: boolean;
  userName: string;
}

function renderEqAndConnectionSections(): string {
  return `
      <!-- Ferni EQ - Superhuman Emotional Intelligence -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.sparkles} Ferni EQ</h3>
        <p class="dev-section__desc">Better than Human - micro-expressions, breath sync, active listening</p>

        <div class="dev-subsection">
          <span class="dev-label">Micro-Expressions (Subliminal)</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Recognition" class="dev-expression-btn dev-expression-btn--beyond" data-micro="recognition" title="Flash of recognition (80ms)">${ICONS.eye} Recognition</button>
            <button aria-label="Concern Flash" class="dev-expression-btn dev-expression-btn--beyond" data-micro="concern_flash" title="Brief concern flash (60ms)">${ICONS.worried} Concern Flash</button>
            <button aria-label="Delight Flash" class="dev-expression-btn dev-expression-btn--beyond" data-micro="delight_flash" title="Micro-delight (100ms)">${ICONS.sparkles} Delight Flash</button>
            <button aria-label="Warmth Pulse" class="dev-expression-btn dev-expression-btn--beyond" data-micro="warmth_pulse" title="Warmth pulse (120ms)">${ICONS.heartPulse} Warmth Pulse</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Active Listening</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="User profile" class="dev-expression-btn dev-expression-btn--beyond" data-listen="micro-nod" title="Barely perceptible nod">${ICONS.user} Micro-Nod</button>
            <button aria-label="User profile" class="dev-expression-btn dev-expression-btn--beyond" data-listen="subtle-nod" title="Subtle acknowledgment nod">${ICONS.user} Subtle Nod</button>
            <button aria-label="User profile" class="dev-expression-btn dev-expression-btn--beyond" data-listen="visible-nod" title="Visible listening nod">${ICONS.user} Visible Nod</button>
            <button aria-label="Lean In" class="dev-expression-btn dev-expression-btn--beyond" data-listen="lean" title="Lean in with interest">${ICONS.layers} Lean In</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Concern Response & Breath Sync</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Mild Concern" class="dev-expression-btn dev-expression-btn--beyond" data-concern="mild" title="Mild concern (subtle)">${ICONS.meh} Mild Concern</button>
            <button aria-label="Moderate" class="dev-expression-btn dev-expression-btn--beyond" data-concern="moderate" title="Moderate concern (visible)">${ICONS.worried} Moderate</button>
            <button aria-label="Significant" class="dev-expression-btn dev-expression-btn--beyond" data-concern="significant" title="Significant concern (active)">${ICONS.frown} Significant</button>
            <button aria-label="Slow (10/min)" class="dev-expression-btn dev-expression-btn--beyond" data-breath="slow" title="Sync to slow breath (10/min)">${ICONS.turtle} Slow (10/min)</button>
            <button aria-label="Normal (15/min)" class="dev-expression-btn dev-expression-btn--beyond" data-breath="normal" title="Sync to normal breath (15/min)">${ICONS.smile} Normal (15/min)</button>
            <button aria-label="Fast (20/min)" class="dev-expression-btn dev-expression-btn--beyond" data-breath="fast" title="Sync to fast breath (20/min)">${ICONS.wind} Fast (20/min)</button>
            <button aria-label="Off" class="dev-expression-btn dev-expression-btn--beyond" data-breath="off" title="Disable breath sync">${ICONS.ban} Off</button>
          </div>
        </div>
      </section>

      <!-- Connection & Audio Testing -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.zap} Connection & Audio</h3>
        <p class="dev-section__desc">Test connection states and audio feedback</p>

        <div class="dev-subsection">
          <span class="dev-label">Connection State</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Refresh" class="dev-expression-btn dev-expression-btn--connection" data-connection="connecting" title="Show connecting state">${ICONS.refresh} Connecting</button>
            <button aria-label="Confirm" class="dev-expression-btn dev-expression-btn--connection" data-connection="connected" title="Show connected state">${ICONS.checkCircle} Connected</button>
            <button aria-label="Disconnected" class="dev-expression-btn dev-expression-btn--connection" data-connection="disconnected" title="Show disconnected state">${ICONS.xCircle} Disconnected</button>
            <button aria-label="Error" class="dev-expression-btn dev-expression-btn--connection" data-connection="error" title="Show error state">${ICONS.alertTriangle} Error</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Sound Effects</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Connect" class="dev-expression-btn dev-expression-btn--sound" data-sound="connect" title="Play connect sound">${ICONS.bell} Connect</button>
            <button aria-label="Disconnect" class="dev-expression-btn dev-expression-btn--sound" data-sound="disconnect" title="Play disconnect sound">${ICONS.bellOff} Disconnect</button>
            <button aria-label="Success" class="dev-expression-btn dev-expression-btn--sound" data-sound="success" title="Play success sound">${ICONS.sparkles} Success</button>
            <button aria-label="Error" class="dev-expression-btn dev-expression-btn--sound" data-sound="error" title="Play error sound">${ICONS.alertCircle} Error</button>
            <button aria-label="Hover" class="dev-expression-btn dev-expression-btn--sound" data-sound="hover" title="Play hover sound">${ICONS.pointer} Hover</button>
            <button aria-label="Click" class="dev-expression-btn dev-expression-btn--sound" data-sound="click" title="Play click sound">${ICONS.click} Click</button>
          </div>
        </div>
      </section>
  `;
}

function renderMessagesModalsStateSections(params: DiagnosticsSectionsParams): string {
  const { connection, activePersonaId, isMuted, userName } = params;

  return `
      <!-- Messages & Transcript -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.drama} Messages & Transcript</h3>
        <p class="dev-section__desc">Inject test messages and transcript entries</p>
        <div class="dev-subsection">
          <span class="dev-label">Messages & Toasts</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="User profile" class="dev-expression-btn dev-expression-btn--message" data-message="user" title="Inject user message">${ICONS.user} User Message</button>
            <button aria-label="Agent Message" class="dev-expression-btn dev-expression-btn--message" data-message="agent" title="Inject agent message">${ICONS.robot} Agent Message</button>
            <button aria-label="Thinking..." class="dev-expression-btn dev-expression-btn--message" data-message="thinking" title="Show thinking indicator">${ICONS.messageCircle} Thinking...</button>
            <button aria-label="Volume" class="dev-expression-btn dev-expression-btn--message" data-message="whisper" title="Show status whisper">${ICONS.volumeOff} Whisper</button>
            <button aria-label="Confirm" class="dev-expression-btn dev-expression-btn--toast" data-toast="success" title="Show success toast">${ICONS.checkCircle} Success</button>
            <button aria-label="Error" class="dev-expression-btn dev-expression-btn--toast" data-toast="error" title="Show error toast">${ICONS.xCircle} Error</button>
            <button aria-label="More information" class="dev-expression-btn dev-expression-btn--toast" data-toast="info" title="Show info toast">${ICONS.info} Info</button>
            <button aria-label="Warning" class="dev-expression-btn dev-expression-btn--toast" data-toast="warning" title="Show warning toast">${ICONS.alertTriangle} Warning</button>
          </div>
        </div>
      </section>

      <!-- Modals & Panels -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.users} Modals & Panels</h3>
        <p class="dev-section__desc">Open various app dialogs and panels</p>
        <div class="dev-subsection">
          <span class="dev-label">Panels & Special</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Analytics" class="dev-expression-btn dev-expression-btn--modal" data-modal="analytics" title="Open analytics">${ICONS.barChart} Analytics</button>
            <button aria-label="History" class="dev-expression-btn dev-expression-btn--modal" data-modal="history" title="Open conversation history">${ICONS.scroll} History</button>
            <button aria-label="Insights" class="dev-expression-btn dev-expression-btn--modal" data-modal="insights" title="Open insights">${ICONS.brain} Insights</button>
            <button aria-label="Predictions" class="dev-expression-btn dev-expression-btn--modal" data-modal="predictions" title="Open predictions">${ICONS.crystalBall} Predictions</button>
            <button aria-label="Restart Tour" class="dev-expression-btn dev-expression-btn--modal" data-modal="tour" title="Restart app tour">${ICONS.target} Restart Tour</button>
            <button aria-label="Confirm" class="dev-expression-btn dev-expression-btn--modal" data-modal="daily" title="Open daily check-in">${ICONS.sun} Daily Check-in</button>
            <button aria-label="Marketplace" class="dev-expression-btn dev-expression-btn--modal" data-modal="marketplace" title="Open marketplace">${ICONS.store} Marketplace</button>
          </div>
        </div>
      </section>

      <!-- Time, Environment & Easter Eggs -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.sun} Environment & Easter Eggs</h3>
        <p class="dev-section__desc">Override time of day, accessibility & special effects</p>
        <div class="dev-subsection">
          <span class="dev-label">Time Override & Accessibility</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Morning" class="dev-expression-btn dev-expression-btn--time" data-time="morning" title="Set to morning (6am)">${ICONS.sunrise} Morning</button>
            <button aria-label="Afternoon" class="dev-expression-btn dev-expression-btn--time" data-time="afternoon" title="Set to afternoon (2pm)">${ICONS.sun} Afternoon</button>
            <button aria-label="Evening" class="dev-expression-btn dev-expression-btn--time" data-time="evening" title="Set to evening (7pm)">${ICONS.sunset} Evening</button>
            <button aria-label="Night" class="dev-expression-btn dev-expression-btn--time" data-time="night" title="Set to night (11pm)">${ICONS.moon} Night</button>
            <button aria-label="Refresh" class="dev-expression-btn dev-expression-btn--time" data-time="reset" title="Use real time">${ICONS.refresh} Real Time</button>
            <button aria-label="Reduced Motion" class="dev-expression-btn dev-expression-btn--a11y" data-a11y="reduce-motion" title="Toggle reduced motion">${ICONS.turtle} Reduced Motion</button>
            <button aria-label="High Contrast" class="dev-expression-btn dev-expression-btn--a11y" data-a11y="high-contrast" title="Toggle high contrast">${ICONS.layers} High Contrast</button>
            <button aria-label="Large Text" class="dev-expression-btn dev-expression-btn--a11y" data-a11y="large-text" title="Toggle large text">${ICONS.activity} Large Text</button>
          </div>
        </div>
        <div class="dev-subsection">
          <span class="dev-label">Easter Eggs</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Confetti" class="dev-expression-btn dev-expression-btn--easter" data-easter="confetti" title="Confetti burst">${ICONS.confetti} Confetti</button>
            <button aria-label="Fireworks" class="dev-expression-btn dev-expression-btn--easter" data-easter="fireworks" title="Fireworks">${ICONS.fireworks} Fireworks</button>
            <button aria-label="Party Mode" class="dev-expression-btn dev-expression-btn--easter" data-easter="party" title="Party mode">${ICONS.party} Party Mode</button>
            <button aria-label="Zen" class="dev-expression-btn dev-expression-btn--easter" data-easter="zen" title="Zen moment">${ICONS.yoga} Zen</button>
          </div>
        </div>
      </section>

      <!-- App State Inspector -->
      <section class="dev-section dev-section--state">
        <h3 class="dev-section__title">${ICONS.code} State Inspector</h3>
        <p class="dev-section__desc">View and modify live app state</p>
        <div class="dev-state-grid" id="dev-state-grid">
          <div class="dev-state-item"><span class="dev-state-label">Connection</span><span class="dev-state-value" id="state-connection">${connection}</span></div>
          <div class="dev-state-item"><span class="dev-state-label">Active Persona</span><span class="dev-state-value" id="state-persona">${activePersonaId}</span></div>
          <div class="dev-state-item"><span class="dev-state-label">Muted</span><span class="dev-state-value" id="state-muted">${isMuted ? 'Yes' : 'No'}</span></div>
          <div class="dev-state-item"><span class="dev-state-label">User Name</span><span class="dev-state-value" id="state-username">${userName}</span></div>
        </div>
        <div class="dev-subsection">
          <span class="dev-label">Toggle States</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Volume" class="dev-expression-btn dev-expression-btn--state" data-state="toggle-mute" title="Toggle muted state">${ICONS.volumeOff} Toggle Mute</button>
            <button aria-label="Refresh" class="dev-expression-btn dev-expression-btn--state" data-state="refresh" title="Refresh state display">${ICONS.refresh} Refresh</button>
          </div>
        </div>
      </section>
  `;
}

export function renderDiagnosticsSections(params: DiagnosticsSectionsParams): string {
  return [renderEqAndConnectionSections(), renderMessagesModalsStateSections(params)].join('\n');
}
