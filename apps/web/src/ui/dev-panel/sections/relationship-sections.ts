/**
 * Dev Panel Moments, Milestones, Progressive Features, Outreach & Music Animation Sections
 */

import { ferniMilestones } from '../../ferni-milestones.ui.js';
import { ICONS } from '../icons.js';

function renderMomentsAndMilestonesSections(): string {
  return `
      <!-- Ferni Moments - Character Expressions -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.heart} Ferni Moments</h3>
        <p class="dev-section__desc">Character expressions (Lucide icons)</p>

        <div class="dev-subsection">
          <span class="dev-label">Emotional</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Celebrate" class="dev-expression-btn" data-moment="celebration" title="Celebration">Celebrate</button>
            <button aria-label="Glow" class="dev-expression-btn" data-moment="warmGlow" title="Warm glow">Glow</button>
            <button aria-label="Idea" class="dev-expression-btn" data-moment="lightbulb" title="Aha moment">Idea</button>
            <button aria-label="Hearts" class="dev-expression-btn" data-moment="hearts" title="Hearts">Hearts</button>
            <button aria-label="Think" class="dev-expression-btn" data-moment="thinking" title="Thinking">Think</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Time of Day</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Coffee" class="dev-expression-btn" data-moment="coffee" title="Morning coffee">Coffee</button>
            <button aria-label="Sun" class="dev-expression-btn" data-moment="sunshine" title="Sunshine">Sun</button>
            <button aria-label="Cozy" class="dev-expression-btn" data-moment="cozy" title="Cozy evening">Cozy</button>
            <button aria-label="Moon" class="dev-expression-btn" data-moment="moonlight" title="Moonlight">Moon</button>
            <button aria-label="Sleepy" class="dev-expression-btn" data-moment="sleepy" title="Sleepy">Sleepy</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Contextual</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Music" class="dev-expression-btn" data-moment="musicNotes" title="Music">Music</button>
            <button aria-label="Sparkle" class="dev-expression-btn" data-moment="sparkle" title="Sparkle">Sparkle</button>
            <button aria-label="Books" class="dev-expression-btn" data-moment="books" title="Books/learning">Books</button>
            <button aria-label="Grow" class="dev-expression-btn" data-moment="growing" title="Growth">Grow</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Connection</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Wave" class="dev-expression-btn" data-moment="wave" title="Wave hello">Wave</button>
            <button aria-label="Nod" class="dev-expression-btn" data-moment="nod" title="Nod">Nod</button>
            <button aria-label="Tilt" class="dev-expression-btn" data-moment="headTilt" title="Curious tilt">Tilt</button>
            <button aria-label="Hi-Five" class="dev-expression-btn" data-moment="highFive" title="High five">Hi-Five</button>
            <button aria-label="Bump" class="dev-expression-btn" data-moment="fistBump" title="Fist bump">Bump</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Milestones</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Birthday" class="dev-expression-btn" data-moment="birthday" title="Birthday">Birthday</button>
            <button aria-label="Streak" class="dev-expression-btn" data-moment="streakFire" title="Streak fire">Streak</button>
            <button aria-label="Trophy" class="dev-expression-btn" data-moment="trophy" title="Trophy">Trophy</button>
            <button aria-label="Level Up" class="dev-expression-btn" data-moment="levelUp" title="Level up">Level Up</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Human Touches</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Yawn" class="dev-expression-btn" data-moment="yawn" title="Yawn">Yawn</button>
            <button aria-label="Stretch" class="dev-expression-btn" data-moment="stretch" title="Stretch">Stretch</button>
            <button aria-label="Breathe" class="dev-expression-btn" data-moment="breathe" title="Deep breath">Breathe</button>
            <button aria-label="Shiver" class="dev-expression-btn" data-moment="shiver" title="Cold/shiver">Shiver</button>
            <button aria-label="Hot" class="dev-expression-btn" data-moment="fan" title="Hot/fan">Hot</button>
          </div>
        </div>
      </section>

      <!-- Ferni Milestones -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.heart} Ferni Milestones</h3>
        <p class="dev-section__desc">Warm relationship celebrations (${ferniMilestones.getCelebratedCount()}/${ferniMilestones.getTotalMilestonesCount()} unlocked)</p>

        <div class="dev-subsection">
          <span class="dev-label">Relationship</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="First Hello" class="dev-expression-btn" data-milestone="first-hello" title="First conversation">First Hello</button>
            <button aria-label="Week" class="dev-expression-btn" data-milestone="week-together" title="7 days">Week</button>
            <button aria-label="Month" class="dev-expression-btn" data-milestone="month-of-growth" title="30 days">Month</button>
            <button aria-label="Welcome Back" class="dev-expression-btn" data-milestone="welcome-back" title="Returned after absence">Welcome Back</button>
            <button aria-label="Streak 7" class="dev-expression-btn" data-milestone="streak-7" title="7-day streak">Streak 7</button>
            <button aria-label="Streak 30" class="dev-expression-btn" data-milestone="streak-30" title="30-day streak">Streak 30</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Team Connection</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Full Circle" class="dev-expression-btn" data-milestone="full-circle" title="Met all personas">Full Circle</button>
            <button aria-label="Found Person" class="dev-expression-btn" data-milestone="found-your-person" title="Deep connection">Found Person</button>
            <button aria-label="Play" class="dev-expression-btn" data-milestone="team-player" title="Natural handoff">Team Player</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Conversation</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Deep Dive" class="dev-expression-btn" data-milestone="deep-dive" title="10+ min conversation">Deep Dive</button>
            <button aria-label="Confirm" class="dev-expression-btn" data-milestone="quick-checkin" title="Brief chat">Quick Check</button>
            <button aria-label="Night Talk" class="dev-expression-btn" data-milestone="night-talk" title="Late night">Night Talk</button>
            <button aria-label="Early Riser" class="dev-expression-btn" data-milestone="early-riser" title="Early morning">Early Riser</button>
            <button aria-label="100 Talks" class="dev-expression-btn" data-milestone="hundred-conversations" title="100 talks">100 Talks</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Discovery & Sweet Moments</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Explorer" class="dev-expression-btn" data-milestone="explorer" title="5 easter eggs">Explorer</button>
            <button aria-label="Secrets" class="dev-expression-btn" data-milestone="secret-keeper" title="All easter eggs">Secrets</button>
            <button aria-label="Themes" class="dev-expression-btn" data-milestone="theme-seeker" title="All themes">Themes</button>
            <button aria-label="Gratitude" class="dev-expression-btn" data-milestone="gratitude" title="Grateful heart">Gratitude</button>
            <button aria-label="Good News" class="dev-expression-btn" data-milestone="celebration" title="Shared good news">Good News</button>
            <button aria-label="Brave" class="dev-expression-btn" data-milestone="brave" title="Talked about hard things">Brave</button>
            <button aria-label="Consistent" class="dev-expression-btn" data-milestone="consistent" title="Regular check-ins">Consistent</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Actions</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Your Journey" class="dev-expression-btn" data-action="open-journey" title="View Your Journey scrapbook">Your Journey</button>
            <button aria-label="Reset All" class="dev-expression-btn dev-expression-btn--danger" data-action="reset-milestones" title="Reset all milestone progress">Reset All</button>
          </div>
        </div>
      </section>
  `;
}

function renderProgressiveAndOutreachSections(): string {
  return `
      <!-- Progressive Relationship Capabilities -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.leaf} Progressive Capabilities</h3>
        <p class="dev-section__desc">Test relationship-building UI capabilities</p>

        <div class="dev-subsection">
          <span class="dev-label">Trust Signals ("Ferni Noticed...")</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Growth" class="dev-expression-btn" data-trust-signal="growth" title="Growth moment">Growth</button>
            <button aria-label="Boundary" class="dev-expression-btn" data-trust-signal="boundary" title="Boundary respected">Boundary</button>
            <button aria-label="Callback" class="dev-expression-btn" data-trust-signal="callback" title="Shared memory">Callback</button>
            <button aria-label="Small Win" class="dev-expression-btn" data-trust-signal="small_win" title="Small win">Small Win</button>
            <button aria-label="Thinking" class="dev-expression-btn" data-trust-signal="thinking_of_you" title="Thinking of you">Thinking</button>
            <button aria-label="Reading" class="dev-expression-btn" data-trust-signal="reading_lines" title="Reading between lines">Reading</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Stage Celebrations</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Getting Started" class="dev-expression-btn" data-stage-celebrate="getting-started" title="Getting Started celebration">Getting Started</button>
            <button aria-label="Building Trust" class="dev-expression-btn" data-stage-celebrate="building-trust" title="Building Trust celebration">Building Trust</button>
            <button aria-label="Established" class="dev-expression-btn" data-stage-celebrate="established" title="Established celebration">Established</button>
            <button aria-label="Deep Partner" class="dev-expression-btn" data-stage-celebrate="deep-partnership" title="Deep Partnership celebration">Deep Partner</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Persona Intros</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Maya" class="dev-expression-btn" data-persona-intro="maya" title="Maya Santos intro">Maya</button>
            <button aria-label="Peter" class="dev-expression-btn" data-persona-intro="peter" title="Peter John intro">Peter</button>
            <button aria-label="Alex" class="dev-expression-btn" data-persona-intro="alex" title="Alex Chen intro">Alex</button>
            <button aria-label="Jordan" class="dev-expression-btn" data-persona-intro="jordan" title="Jordan Taylor intro">Jordan</button>
            <button aria-label="Nayan" class="dev-expression-btn" data-persona-intro="nayan" title="Nayan Patel intro">Nayan</button>
          </div>
        </div>

        <div class="dev-subsection">
          <span class="dev-label">Feature Hints & Progress</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Rituals" class="dev-expression-btn" data-feature-hint="custom-rituals-intro" title="Custom Rituals hint">Rituals</button>
            <button aria-label="Memory" class="dev-expression-btn" data-feature-hint="memory-timeline-intro" title="Memory Timeline hint">Memory</button>
            <button aria-label="Reset Hints" class="dev-expression-btn dev-expression-btn--danger" data-action="reset-hints" title="Reset dismissed hints">Reset Hints</button>
            <button aria-label="Toggle" class="dev-expression-btn" data-action="toggle-progress" title="Toggle progress indicator visibility">Toggle</button>
            <button aria-label="Expand" class="dev-expression-btn" data-action="expand-progress" title="Force expand progress details">Expand</button>
          </div>
        </div>
      </section>

      <!-- Semantic Intelligence -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.brain} Ferni's Understanding</h3>
        <p class="dev-section__desc">What Ferni notices about your patterns and growth</p>
        <div class="dev-subsection">
          <span class="dev-label">Deep Insights</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Open Insights" class="dev-action-btn dev-action-btn--primary" data-action="open-semantic-intelligence" title="View what Ferni has learned about you">${ICONS.lightbulb} What I've Noticed</button>
          </div>
        </div>
      </section>

      <!-- Outreach Testing (Email/SMS) -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.mail} Outreach Testing</h3>
        <p class="dev-section__desc">Test email and SMS delivery</p>
        <div class="dev-subsection">
          <span class="dev-label">Sequences & Direct</span>
          <div class="dev-expression-buttons" role="button" tabindex="0">
            <button aria-label="Welcome" class="dev-expression-btn" data-outreach="welcome-day0" title="Send Day 0 welcome">Welcome</button>
            <button aria-label="Day 3" class="dev-expression-btn" data-outreach="welcome-day3" title="Send Day 3 check-in">Day 3</button>
            <button aria-label="Week" class="dev-expression-btn" data-outreach="welcome-week" title="Send 1 week email">Week</button>
            <button aria-label="Send Milestone" class="dev-expression-btn" data-outreach="milestone" title="Send test milestone email">Send Milestone</button>
            <button aria-label="Streak 5" class="dev-expression-btn" data-outreach="streak-5" title="5-day streak reminder">Streak 5</button>
            <button aria-label="Streak 14" class="dev-expression-btn" data-outreach="streak-14" title="14-day streak reminder">Streak 14</button>
            <button aria-label="Test Email" class="dev-expression-btn" data-outreach="test-email" title="Test email delivery">Test Email</button>
            <button aria-label="Test SMS" class="dev-expression-btn" data-outreach="test-sms" title="Test SMS delivery">Test SMS</button>
          </div>
        </div>
      </section>

      <!-- Music Animation Tester -->
      <section class="dev-section">
        <h3 class="dev-section__title">${ICONS.music} Music Animations</h3>
        <p class="dev-section__desc">Test bass-reactive music visualization</p>
        <div class="dev-music-buttons" role="button" tabindex="0">
          <button aria-label="Play" class="dev-music-btn" data-action="start-music" title="Start simulated music">${ICONS.play} Start Music</button>
          <button aria-label="Stop" class="dev-music-btn" data-action="stop-music" title="Stop with fun outro">${ICONS.stop} Stop Music</button>
          <button aria-label="Volume" class="dev-music-btn" data-action="duck-music" title="Simulate agent talking over music">${ICONS.volumeLow} Duck</button>
          <button aria-label="Volume" class="dev-music-btn" data-action="unduck-music" title="Restore full volume">${ICONS.volumeHigh} Unduck</button>
        </div>
        <div class="dev-music-buttons" role="button" tabindex="0" style="margin-top: var(--space-2);">
          <button aria-label="Our Song" class="dev-music-btn" data-action="our-song" title="Test 'Our Song' - shared musical memory">${ICONS.heart} Our Song</button>
        </div>
      </section>
  `;
}

export function renderRelationshipSections(): string {
  return [renderMomentsAndMilestonesSections(), renderProgressiveAndOutreachSections()].join('\n');
}
