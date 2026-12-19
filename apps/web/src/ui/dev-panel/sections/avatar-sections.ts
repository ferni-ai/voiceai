/**
 * Dev Panel Soul, Avatar Lamp, Handoff & Avatar Expression Tester Sections
 */

import { TEAM_MEMBERS } from '../../../services/team-unlock.service.js';
import { ICONS } from '../icons.js';

function renderSoulAndLampSections(): string {
  return `
      <!-- Soul & Delight -->
      <section class="dev-section dev-section--soul">
        <h3 class="dev-section__title">${ICONS.eye} Soul & Delight</h3>
        <p class="dev-section__desc">Delightful surprises that make Ferni feel alive</p>

        <div class="dev-subsection">
          <span class="dev-label">${ICONS.sparkles} Core Magic</span>
          <div class="dev-soul-buttons" role="button" tabindex="0">
            <button aria-label="Awakening" class="dev-soul-btn dev-soul-btn--primary" data-soul="awakening" title="First launch experience">${ICONS.sunrise} Awakening</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">${ICONS.sparkle} Reactions</span>
          <div class="dev-soul-buttons" role="button" tabindex="0">
            <button aria-label="Celebrate" class="dev-soul-btn" data-soul="celebrate" title="Celebration burst">${ICONS.party} Celebrate</button>
            <button aria-label="Empathy" class="dev-soul-btn" data-soul="empathy" title="Empathy pulse">${ICONS.heart} Empathy</button>
            <button aria-label="Wink" class="dev-soul-btn" data-soul="wink" title="Quick wink">${ICONS.wink} Wink</button>
            <button aria-label="Curious Tilt" class="dev-soul-btn" data-soul="curious-tilt" title="Interested tilt">${ICONS.thinking} Curious Tilt</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">${ICONS.moon} Ambient</span>
          <div class="dev-soul-buttons" role="button" tabindex="0">
            <button aria-label="Pause" class="dev-soul-btn" data-soul="pause-tracking" title="Pause eye tracking 3s">${ICONS.pause} Pause Tracking</button>
            <button aria-label="Secret Smile" class="dev-soul-btn" data-soul="secret-smile" title="Avatar smiles secretly">${ICONS.smile} Secret Smile</button>
            <button aria-label="Sleepy" class="dev-soul-btn" data-soul="sleepy" title="Late night yawn">${ICONS.sleepy} Sleepy</button>
          </div>
        </div>
      </section>

      <!-- Avatar Lamp - Pixar Body Language -->
      <section class="dev-section dev-section--lamp">
        <h3 class="dev-section__title">${ICONS.movie} Avatar Lamp (Luxo Jr.)</h3>
        <p class="dev-section__desc">Pixar-quality body language - no face, pure emotion</p>

        <div class="dev-subsection">
          <span class="dev-label">${ICONS.kangaroo} Core Movements</span>
          <div class="dev-lamp-buttons" role="button" tabindex="0">
            <button aria-label="Move up" class="dev-lamp-btn dev-lamp-btn--primary" data-lamp="bounce" title="Excitement bounce">${ICONS.arrowUp} Bounce</button>
            <button aria-label="Big Bounce" class="dev-lamp-btn" data-lamp="bounce-big" title="Big celebration bounce">${ICONS.party} Big Bounce</button>
            <button aria-label="Move up" class="dev-lamp-btn" data-lamp="tilt-right" title="Curious tilt">${ICONS.arrowUpRight} Tilt Right</button>
            <button aria-label="Move up" class="dev-lamp-btn" data-lamp="tilt-left" title="Confused tilt">${ICONS.arrowUpLeft} Tilt Left</button>
            <button aria-label="Move up" class="dev-lamp-btn" data-lamp="tilt-forward" title="Listening lean">${ICONS.arrowUp} Lean In</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">${ICONS.lightbulb} Reactions</span>
          <div class="dev-lamp-buttons" role="button" tabindex="0">
            <button aria-label="Perk Up" class="dev-lamp-btn" data-lamp="perk-up" title="Aha! moment">${ICONS.zap} Perk Up</button>
            <button aria-label="Nod" class="dev-lamp-btn" data-lamp="nod" title="Understanding nod">${ICONS.thumbsUp} Nod</button>
            <button aria-label="Slow Nod" class="dev-lamp-btn" data-lamp="nod-slow" title="Thoughtful nod">${ICONS.thinking} Slow Nod</button>
            <button aria-label="Shake" class="dev-lamp-btn" data-lamp="shake" title="Playful shake">${ICONS.laughing} Shake</button>
            <button aria-label="Shrink" class="dev-lamp-btn" data-lamp="shrink" title="Empathy/sadness">${ICONS.frown} Shrink</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">${ICONS.drama} Emotion Presets</span>
          <div class="dev-lamp-buttons" role="button" tabindex="0">
            <button aria-label="Happy" class="dev-lamp-btn" data-lamp-emotion="happy" title="Happy">${ICONS.smile} Happy</button>
            <button aria-label="Excited" class="dev-lamp-btn" data-lamp-emotion="excited" title="Excited">${ICONS.sparkles} Excited</button>
            <button aria-label="Curious" class="dev-lamp-btn" data-lamp-emotion="curious" title="Curious">${ICONS.thinking} Curious</button>
            <button aria-label="Listening" class="dev-lamp-btn" data-lamp-emotion="listening" title="Listening">${ICONS.mic} Listening</button>
            <button aria-label="Thinking" class="dev-lamp-btn" data-lamp-emotion="thinking" title="Thinking">${ICONS.messageCircle} Thinking</button>
            <button aria-label="Empathetic" class="dev-lamp-btn" data-lamp-emotion="empathetic" title="Empathetic">${ICONS.heart} Empathetic</button>
            <button aria-label="Proud" class="dev-lamp-btn" data-lamp-emotion="proud" title="Proud">${ICONS.trophy} Proud</button>
            <button aria-label="Celebrating" class="dev-lamp-btn" data-lamp-emotion="celebrating" title="Celebrating">${ICONS.confetti} Celebrating</button>
            <button aria-label="Neutral" class="dev-lamp-btn" data-lamp-emotion="neutral" title="Reset to neutral">${ICONS.circleEmpty} Neutral</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">${ICONS.activity} Breathing</span>
          <div class="dev-lamp-buttons" role="button" tabindex="0">
            <button aria-label="Play" class="dev-lamp-btn" data-lamp="breathing-start" title="Start breathing">${ICONS.play} Start</button>
            <button aria-label="Stop" class="dev-lamp-btn" data-lamp="breathing-stop" title="Stop breathing">${ICONS.stop} Stop</button>
          </div>
        </div>
      </section>
  `;
}

function renderHandoffAndExpressionTesterSections(): string {
  return `
      <!-- Agent Tester -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.users} Handoff Tester</h3>
        <div class="dev-handoff-buttons" role="button" tabindex="0">
          ${TEAM_MEMBERS.filter((m) => m.id !== 'ferni')
            .map(
              (member) => `
            <button aria-label="Go forward" class="dev-handoff-btn" data-persona="${member.id}">
              → ${member.displayName}
            </button>
          `
            )
            .join('')}
        </div>
      </section>

      <!-- Avatar Expression Tester -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.drama} Avatar Expressions</h3>
        <p class="dev-section__desc">Test Ferni's emotional animations</p>
        <div class="dev-expression-buttons" role="button" tabindex="0">
          <button aria-label="Chuckle" class="dev-expression-btn" data-expression="chuckle" title="For humor/jokes">${ICONS.smile} Chuckle</button>
          <button aria-label="Empathy" class="dev-expression-btn" data-expression="empathy" title="For sad moments">${ICONS.heart} Empathy</button>
          <button aria-label="Delight" class="dev-expression-btn" data-expression="delight" title="For excitement">${ICONS.party} Delight</button>
          <button aria-label="Contemplate" class="dev-expression-btn" data-expression="contemplate" title="For deep moments">${ICONS.thinking} Contemplate</button>
          <button aria-label="Encourage" class="dev-expression-btn" data-expression="encourage" title="For motivation">${ICONS.flex} Encourage</button>
          <button aria-label="Surprise" class="dev-expression-btn" data-expression="surprise" title="For revelations">${ICONS.openMouth} Surprise</button>
          <button aria-label="Settle" class="dev-expression-btn" data-expression="settle" title="For calming">${ICONS.smile} Settle</button>
          <button aria-label="Blink" class="dev-expression-btn" data-expression="blink" title="Zen blink">${ICONS.eye} Blink</button>
        </div>
        <div class="dev-expression-buttons" role="button" tabindex="0" style="margin-top: 8px;">
          <button aria-label="Confirm" class="dev-expression-btn dev-expression-btn--feedback" data-expression="success" title="Success feedback">${ICONS.check} Success</button>
          <button aria-label="Error" class="dev-expression-btn dev-expression-btn--feedback" data-expression="error" title="Error feedback">${ICONS.x} Error</button>
          <button aria-label="Warning" class="dev-expression-btn dev-expression-btn--feedback" data-expression="warning" title="Warning feedback">${ICONS.alertTriangle} Warning</button>
          <button aria-label="More information" class="dev-expression-btn dev-expression-btn--feedback" data-expression="info" title="Info feedback">${ICONS.info} Info</button>
        </div>

        <p class="dev-section__desc" style="margin-top: 12px;">Fun Reactions (delightful avatar movements)</p>
        <div class="dev-expression-buttons" role="button" tabindex="0">
          <button aria-label="Happy" class="dev-expression-btn dev-expression-btn--reaction" data-reaction="happy" title="Bounce for good news">${ICONS.party} Happy</button>
          <button aria-label="Curious" class="dev-expression-btn dev-expression-btn--reaction" data-reaction="curious" title="Tilt for 'tell me more'">${ICONS.thinking} Curious</button>
          <button aria-label="Empathy" class="dev-expression-btn dev-expression-btn--reaction" data-reaction="empathy" title="Nod for understanding">${ICONS.hugging} Empathy</button>
          <button aria-label="Laugh" class="dev-expression-btn dev-expression-btn--reaction" data-reaction="laugh" title="Wobble for humor">${ICONS.laughing} Laugh</button>
          <button aria-label="Surprise" class="dev-expression-btn dev-expression-btn--reaction" data-reaction="surprise" title="Pop for wow moments">${ICONS.surprised} Surprise</button>
        </div>
      </section>
  `;
}

export function renderAvatarSections(): string {
  return [renderSoulAndLampSections(), renderHandoffAndExpressionTesterSections()].join('\n');
}
