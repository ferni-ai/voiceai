/**
 * Dev Panel Advanced Behaviors, Emotion System & Enhanced Effects Sections
 */

import { ICONS } from '../icons.js';

function renderAdvancedBehaviorsSection(): string {
  return `
      <!-- Advanced Behaviors -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.sparkles} Advanced Behaviors</h3>
        <p class="dev-section__desc">Test listening, speaking rhythm, greetings & celebrations</p>

        <div class="dev-subsection">
          <span class="dev-label">Voice Modes</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Start Listening" class="dev-expression-btn dev-expression-btn--mode" data-mode="start-listening" title="Simulate someone speaking">${ICONS.mic} Start Listening</button>
            <button aria-label="Stop" class="dev-expression-btn dev-expression-btn--mode" data-mode="stop-listening" title="Stop listening mode">${ICONS.volumeOff} Stop Listening</button>
            <button aria-label="Volume" class="dev-expression-btn dev-expression-btn--mode" data-mode="start-speaking" title="Simulate agent speaking">${ICONS.speaker} Start Speaking</button>
            <button aria-label="Stop" class="dev-expression-btn dev-expression-btn--mode" data-mode="stop-speaking" title="Stop speaking mode">${ICONS.volumeOff} Stop Speaking</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Greetings</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Morning" class="dev-expression-btn dev-expression-btn--greeting" data-greeting="morning" title="Morning energy">${ICONS.sunrise} Morning</button>
            <button aria-label="Evening" class="dev-expression-btn dev-expression-btn--greeting" data-greeting="evening" title="Evening calm">${ICONS.moon} Evening</button>
            <button aria-label="Late Night" class="dev-expression-btn dev-expression-btn--greeting" data-greeting="latenight" title="Late night gentle">${ICONS.moon} Late Night</button>
            <button aria-label="Welcome Back" class="dev-expression-btn dev-expression-btn--greeting" data-greeting="welcomeback" title="Returning friend">${ICONS.hand} Welcome Back</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Celebrations</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="5-Day Streak" class="dev-expression-btn dev-expression-btn--celebrate" data-celebration="streak-5" title="5-day streak">${ICONS.flame} 5-Day Streak</button>
            <button aria-label="30-Day Streak" class="dev-expression-btn dev-expression-btn--celebrate" data-celebration="streak-30" title="30-day streak (max)">${ICONS.flame} 30-Day Streak</button>
            <button aria-label="Goal Complete" class="dev-expression-btn dev-expression-btn--celebrate" data-celebration="goal" title="Goal completed">${ICONS.target} Goal Complete</button>
            <button aria-label="New Team Member" class="dev-expression-btn dev-expression-btn--celebrate" data-celebration="team" title="Meet new team member">${ICONS.handshake} New Team Member</button>
            <button aria-label="Winter Solstice" class="dev-expression-btn dev-expression-btn--celebrate dev-expression-btn--solstice" data-celebration="winter-solstice" title="Winter Solstice - Full cinematic experience">
              ${ICONS.sunset} Winter Solstice
            </button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Thinking</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Start Deep Thinking" class="dev-expression-btn dev-expression-btn--thinking" data-thinking="start" title="Deep contemplation">${ICONS.brain} Start Deep Thinking</button>
            <button aria-label="Stop" class="dev-expression-btn dev-expression-btn--thinking" data-thinking="stop" title="Insight achieved">${ICONS.lightbulb} Stop (with insight)</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Conversation Flow</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Warm Goodbye" class="dev-expression-btn dev-expression-btn--wrap-up" data-wrap-up="warm" title="Warm goodbye">${ICONS.hand} Warm Goodbye</button>
            <button aria-label="Encouraging" class="dev-expression-btn dev-expression-btn--wrap-up" data-wrap-up="encouraging" title="Encouraging farewell">${ICONS.flex} Encouraging</button>
            <button aria-label="Thoughtful" class="dev-expression-btn dev-expression-btn--wrap-up" data-wrap-up="thoughtful" title="Thoughtful goodbye">${ICONS.thinking} Thoughtful</button>
            <button aria-label="Caring" class="dev-expression-btn dev-expression-btn--wrap-up" data-wrap-up="caring" title="Caring goodbye">${ICONS.heart} Caring</button>
            <button aria-label="Reset" class="dev-expression-btn dev-expression-btn--wrap-up dev-expression-btn--reset" data-wrap-up="reset" title="Reset wrap-up state">${ICONS.rotateCcw} Reset</button>
          </div>
        </div>
      </section>
  `;
}

function renderWaveformPreview(): string {
  const shapes: Array<{ shape: string; label: string; mod: string; heights: number[] }> = [
    { shape: 'neutral', label: 'Neutral', mod: '', heights: [30, 50, 70, 85, 100, 85, 70, 50, 30] },
    {
      shape: 'happy',
      label: 'Happy (Smile)',
      mod: 'waveform-bars--happy',
      heights: [90, 70, 50, 40, 35, 40, 50, 70, 90],
    },
    {
      shape: 'sad',
      label: 'Sad (Frown)',
      mod: 'waveform-bars--sad',
      heights: [20, 35, 55, 75, 85, 75, 55, 35, 20],
    },
    {
      shape: 'excited',
      label: 'Excited (Bouncy)',
      mod: 'waveform-bars--excited',
      heights: [85, 95, 100, 90, 100, 90, 100, 95, 85],
    },
  ];

  return shapes
    .map(
      (s) => `
            <div class="waveform-shape" data-shape="${s.shape}">
              <span>${s.label}</span>
              <div class="waveform-bars ${s.mod}">
                ${s.heights.map((h) => `<span style="height: ${h}%"></span>`).join('')}
              </div>
            </div>`
    )
    .join('');
}

function renderEmotionAndEffectsSections(): string {
  return `
      <!-- Ferni Emotion System -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.heart} Ferni Emotion System</h3>
        <p class="dev-section__desc">Test the emotion state machine - affects breathing, glow, quirks</p>

        <div class="dev-subsection">
          <span class="dev-label">Core & More Emotions</span>
          <div class="dev-emotion-buttons" role="button" tabindex="0">
            <button aria-label="Neutral" class="dev-emotion-btn" data-emotion="neutral" title="Default calm state">${ICONS.meh} Neutral</button>
            <button aria-label="Happy" class="dev-emotion-btn" data-emotion="happy" title="Positive, smiling waveform">${ICONS.smile} Happy</button>
            <button aria-label="Excited" class="dev-emotion-btn" data-emotion="excited" title="High energy, fast breathing">${ICONS.party} Excited</button>
            <button aria-label="Curious" class="dev-emotion-btn" data-emotion="curious" title="Attentive, interested">${ICONS.thinking} Curious</button>
            <button aria-label="Thinking" class="dev-emotion-btn" data-emotion="thinking" title="Slow, contemplative">${ICONS.brain} Thinking</button>
            <button aria-label="Calm" class="dev-emotion-btn" data-emotion="calm" title="Peaceful, slow breathing">${ICONS.smile} Calm</button>
            <button aria-label="Sad" class="dev-emotion-btn" data-emotion="sad" title="Empathetic, sighing">${ICONS.frown} Sad</button>
            <button aria-label="Frustrated" class="dev-emotion-btn" data-emotion="frustrated" title="Agitated, irregular">${ICONS.angry} Frustrated</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Character Reactions & Flash (2s)</span>
          <div class="dev-emotion-buttons" role="button" tabindex="0">
            <button aria-label="Nod" class="dev-reaction-btn" data-reaction="nod" title="Agreement with follow-through">${ICONS.thumbsUp} Nod</button>
            <button aria-label="Shake" class="dev-reaction-btn" data-reaction="shake" title="Gentle disagreement">${ICONS.thumbsDown} Shake</button>
            <button aria-label="Bounce" class="dev-reaction-btn" data-reaction="bounce" title="Excited hop with squash/stretch">${ICONS.kangaroo} Bounce</button>
            <button aria-label="Celebrate" class="dev-reaction-btn" data-reaction="celebrate" title="Full celebration sequence">${ICONS.confetti} Celebrate</button>
            <button aria-label="Flash Excited" class="dev-flash-btn" data-flash="excited" title="Brief excitement">${ICONS.zap} Flash Excited</button>
            <button aria-label="Flash Happy" class="dev-flash-btn" data-flash="happy" title="Brief happiness">${ICONS.zap} Flash Happy</button>
            <button aria-label="Flash Curious" class="dev-flash-btn" data-flash="curious" title="Brief curiosity">${ICONS.zap} Flash Curious</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Waveform Emotion Shapes</span>
          <div class="dev-waveform-preview">${renderWaveformPreview()}</div>
        </div>
      </section>

      <!-- Enhanced Expressiveness -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.sparkles} Enhanced Effects</h3>
        <p class="dev-section__desc">Dramatic avatar effects - aura, ripples, squash & stretch</p>

        <div class="dev-subsection">
          <span class="dev-label">Dramatic Moves</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Dramatic Bounce" class="dev-expression-btn dev-expression-btn--dramatic" data-dramatic="bounce" title="character-style bounce">${ICONS.drama} Dramatic Bounce</button>
            <button aria-label="Excited Wobble" class="dev-expression-btn dev-expression-btn--dramatic" data-dramatic="wobble" title="Excited wobble">${ICONS.tent} Excited Wobble</button>
            <button aria-label="Head Shake" class="dev-expression-btn dev-expression-btn--dramatic" data-dramatic="shake" title="Concerned head shake">${ICONS.worried} Head Shake</button>
            <button aria-label="Perky!" class="dev-expression-btn dev-expression-btn--dramatic" data-dramatic="perky" title="Perky attention">${ICONS.eye} Perky!</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Ring, Aura & Ripple</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Slow Beat" class="dev-expression-btn dev-expression-btn--ring" data-ring="heartbeat-slow" title="Calm heartbeat">${ICONS.heartPulse} Slow Beat</button>
            <button aria-label="Fast Beat" class="dev-expression-btn dev-expression-btn--ring" data-ring="heartbeat-fast" title="Excited heartbeat">${ICONS.heartPulse} Fast Beat</button>
            <button aria-label="Stop" class="dev-expression-btn dev-expression-btn--ring" data-ring="heartbeat-stop" title="Stop heartbeat">${ICONS.volumeOff} Stop Beat</button>
            <button aria-label="Aura Pulse" class="dev-expression-btn dev-expression-btn--ring" data-ring="aura" title="Pulse emotion aura">${ICONS.rainbow} Aura Pulse</button>
            <button aria-label="Single Ripple" class="dev-expression-btn dev-expression-btn--ripple" data-ripple="single" title="Single ripple">${ICONS.circleDot} Single Ripple</button>
            <button aria-label="Multi Ripple" class="dev-expression-btn dev-expression-btn--ripple" data-ripple="multi" title="Multiple ripples">${ICONS.circle} Multi Ripple</button>
            <button aria-label="Burst!" class="dev-expression-btn dev-expression-btn--ripple" data-ripple="burst" title="Celebration burst">${ICONS.zap} Burst!</button>
            <button aria-label="BIG Celebration" class="dev-expression-btn dev-expression-btn--ripple" data-ripple="big" title="BIG celebration">${ICONS.fireworks} BIG Celebration</button>
          </div>
        </div>
      </section>
  `;
}

export function renderExpressionSections(): string {
  return [renderAdvancedBehaviorsSection(), renderEmotionAndEffectsSections()].join('\n');
}
