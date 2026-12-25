/**
 * Dev Panel Ferni Eye-Lid Expressions, Morph & Sidekicks Section
 */

import { ICONS } from '../icons.js';

interface SidekickCategory {
  icon: string;
  label: string;
  items: Array<[string, string, string, string]>;
}

const SIDEKICK_CATEGORIES: SidekickCategory[] = [
  {
    icon: ICONS.sun,
    label: 'Time of Day',
    items: [
      ['coffee', 'Coffee', 'Morning coffee', ICONS.coffee],
      ['sun', 'Sun', 'Sunshine', ICONS.sun],
      ['sunrise', 'Sunrise', 'Sunrise', ICONS.sunrise],
      ['sunset', 'Sunset', 'Sunset', ICONS.sunset],
      ['moon', 'Moon', 'Moon', ICONS.moon],
      ['flame', 'Flame', 'Cozy flame', ICONS.flame],
      ['clock', 'Clock', 'Time', ICONS.clock],
      ['alarm', 'Alarm', 'Alarm', ICONS.alarm],
    ],
  },
  {
    icon: ICONS.heart,
    label: 'Emotions',
    items: [
      ['heart', 'Heart', 'Love', ICONS.heart],
      ['heartPulse', 'Heart Pulse', 'Heart pulse', ICONS.heartPulse],
      ['sparkles', 'Sparkles', 'Sparkles', ICONS.sparkles],
      ['smile', 'Smile', 'Smile', ICONS.smile],
      ['laughing', 'Laughing', 'Laughing', ICONS.laughing],
      ['wink', 'Wink', 'Wink', ICONS.wink],
      ['hug', 'Hug', 'Hug', ICONS.hugging],
      ['thumbsUp', 'Thumbs Up', 'Thumbs up', ICONS.thumbsUp],
    ],
  },
  {
    icon: ICONS.lightbulb,
    label: 'Ideas & Thinking',
    items: [
      ['lightbulb', 'Lightbulb', 'Idea', ICONS.lightbulb],
      ['brain', 'Brain', 'Thinking', ICONS.brain],
      ['thinking', 'Thinking', 'Pondering', ICONS.thinking],
      ['compass', 'Compass', 'Direction', ICONS.compass],
      ['focus', 'Focus', 'Focus', ICONS.focus],
      ['target', 'Target', 'Goal', ICONS.target],
      ['search', 'Search', 'Search', ICONS.search],
    ],
  },
  {
    icon: ICONS.hand,
    label: 'Gestures',
    items: [
      ['hand', 'Wave', 'Wave', ICONS.hand],
      ['handshake', 'Handshake', 'Handshake', ICONS.handshake],
      ['pointer', 'Pointer', 'Pointer', ICONS.pointer],
      ['flex', 'Flex', 'Strength', ICONS.flex],
    ],
  },
  {
    icon: ICONS.music,
    label: 'Activities',
    items: [
      ['music', 'Music', 'Music', ICONS.music],
      ['headphones', 'Headphones', 'Listening', ICONS.headphones],
      ['book', 'Book', 'Reading', ICONS.book],
      ['bookOpen', 'Book Open', 'Learning', ICONS.bookOpen],
      ['palette', 'Palette', 'Art', ICONS.palette],
      ['brush', 'Brush', 'Creative', ICONS.brush],
      ['gamepad', 'Gamepad', 'Gaming', ICONS.gamepad],
      ['yoga', 'Yoga', 'Wellness', ICONS.yoga],
    ],
  },
  {
    icon: ICONS.trophy,
    label: 'Celebrations',
    items: [
      ['trophy', 'Trophy', 'Achievement', ICONS.trophy],
      ['star', 'Star', 'Star', ICONS.star],
      ['crown', 'Crown', 'Recognition', ICONS.crown],
      ['gift', 'Gift', 'Gift', ICONS.gift],
      ['cake', 'Cake', 'Birthday', ICONS.cake],
      ['party', 'Party', 'Party', ICONS.party],
      ['confetti', 'Confetti', 'Confetti', ICONS.confetti],
      ['rocket', 'Rocket', 'Launch', ICONS.rocket],
    ],
  },
  {
    icon: ICONS.leaf,
    label: 'Nature & Weather',
    items: [
      ['leaf', 'Leaf', 'Nature', ICONS.leaf],
      ['flower', 'Flower', 'Flower', ICONS.flower],
      ['sprout', 'Sprout', 'Growth', ICONS.sparkle],
      ['grow', 'Grow', 'Growing', ICONS.grow],
      ['cloud', 'Cloud', 'Cloud', ICONS.cloud],
      ['cloudRain', 'Rain', 'Rain', ICONS.cloudRain],
      ['snowflake', 'Snowflake', 'Snow', ICONS.snowflake],
      ['rainbow', 'Rainbow', 'Rainbow', ICONS.rainbow],
      ['waves', 'Waves', 'Waves', ICONS.waves],
    ],
  },
  {
    icon: ICONS.zap,
    label: 'Energy & Motivation',
    items: [
      ['zap', 'Zap', 'Energy', ICONS.zap],
      ['trendingUp', 'Trending Up', 'Progress', ICONS.trendingUp],
      ['activity', 'Activity', 'Activity', ICONS.activity],
      ['flag', 'Flag', 'Milestone', ICONS.flag],
    ],
  },
  {
    icon: ICONS.chat,
    label: 'Communication',
    items: [
      ['chat', 'Chat', 'Chat', ICONS.chat],
      ['messageCircle', 'Message', 'Message', ICONS.messageCircle],
      ['bell', 'Bell', 'Reminder', ICONS.bell],
      ['mail', 'Mail', 'Email', ICONS.mail],
      ['mic', 'Mic', 'Voice', ICONS.mic],
    ],
  },
  {
    icon: ICONS.sparkles,
    label: 'More',
    items: [
      ['eye', 'Eye', 'Vision', ICONS.eye],
      ['calendar', 'Calendar', 'Schedule', ICONS.calendar],
      ['checkCircle', 'Check', 'Done', ICONS.checkCircle],
      ['magic', 'Magic', 'Magic', ICONS.magic],
      ['layers', 'Layers', 'Layers', ICONS.layers],
      ['info', 'Info', 'Info', ICONS.info],
    ],
  },
];

function renderFerniEyeAndMorphSubsections(): string {
  return `
        <div class="dev-subsection">
          <span class="dev-label">Eye Lid Expressions</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Happy" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="happy" title="Squinted, warm">${ICONS.smile} Happy</button>
            <button aria-label="Delighted" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="delighted" title="Happy + sparkle">${ICONS.sparkles} Delighted</button>
            <button aria-label="Surprised" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="surprised" title="Wide eyes">${ICONS.surprised} Surprised</button>
            <button aria-label="Curious" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="curious" title="Head tilt">${ICONS.thinking} Curious</button>
            <button aria-label="Skeptical" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="skeptical" title="One brow up">${ICONS.thinking} Skeptical</button>
            <button aria-label="Worried" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="worried" title="Angled brows">${ICONS.worried} Worried</button>
            <button aria-label="Sad" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="sad" title="Droopy lids">${ICONS.frown} Sad</button>
            <button aria-label="Sleepy" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="sleepy" title="Heavy lids">${ICONS.sleepy} Sleepy</button>
            <button aria-label="Thinking" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="thinking" title="Looking away">${ICONS.messageCircle} Thinking</button>
            <button aria-label="Empathetic" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="empathetic" title="Soft understanding">${ICONS.hugging} Empathetic</button>
            <button aria-label="Excited" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="excited" title="Wide + sparkle">${ICONS.party} Excited</button>
            <button aria-label="Neutral" class="dev-expression-btn dev-expression-btn--ferni" data-ferni-expr="neutral" title="Reset to neutral">${ICONS.meh} Neutral</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Advanced Reactions</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Double-Take" class="dev-expression-btn dev-expression-btn--ferni-react" data-ferni-react="doubleTake" title="Look away → snap back">${ICONS.eye} Double-Take</button>
            <button aria-label="Pause" class="dev-expression-btn dev-expression-btn--ferni-react" data-ferni-react="heldPose" title="Hold at peak emotion">${ICONS.pause} Held Pose</button>
            <button aria-label="Refresh" class="dev-expression-btn dev-expression-btn--ferni-react" data-ferni-react="lookAway" title="Thinking look away">${ICONS.refresh} Look Away</button>
            <button aria-label="Nervous" class="dev-expression-btn dev-expression-btn--ferni-react" data-ferni-react="nervousEnergy" title="Fidget trembles">${ICONS.worried} Nervous</button>
            <button aria-label="Sparkle" class="dev-expression-btn dev-expression-btn--ferni-react" data-ferni-react="delightSparkle" title="Eye sparkle effect">${ICONS.sparkle} Sparkle</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Text-to-Icon Morph</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Idea Morph" class="dev-expression-btn dev-expression-btn--ferni-morph" data-morph="lightbulb" title="Morph to idea icon">${ICONS.lightbulb} Idea Morph</button>
            <button aria-label="Heart Morph" class="dev-expression-btn dev-expression-btn--ferni-morph" data-morph="heart" title="Morph to heart">${ICONS.heart} Heart Morph</button>
            <button aria-label="Sparkle Morph" class="dev-expression-btn dev-expression-btn--ferni-morph" data-morph="sparkles" title="Morph to sparkles">${ICONS.sparkles} Sparkle Morph</button>
          </div>
        </div>
  `;
}

function renderSidekicksSubsection(): string {
  const blocks = SIDEKICK_CATEGORIES.map(
    (cat) => `
          <p class="dev-sidekick-category">${cat.icon} ${cat.label}</p>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            ${cat.items
              .map(
                ([key, aria, title, svg]) =>
                  `<button aria-label="${aria}" class="dev-expression-btn dev-expression-btn--sidekick" data-sidekick="${key}" title="${title}">${svg}</button>`
              )
              .join('')}
          </div>`
  ).join('');

  return `
        <div class="dev-subsection">
          <span class="dev-label">${ICONS.hand} Side Expressions (80+ Icons!)</span>
          <p class="dev-sidekick-hint">Icons float beside avatar like expressive "hands"</p>
          ${blocks}
        </div>
  `;
}

export function renderSidekickSections(): string {
  return `
      <!-- Ferni Expressions - Eye Lid Expressions & Sidekicks -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.movie} Ferni Expressions</h3>
        <p class="dev-section__desc">Eye lid expressions & advanced reactions</p>
        ${renderFerniEyeAndMorphSubsections()}
        ${renderSidekicksSubsection()}
      </section>
  `;
}
